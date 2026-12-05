"""Write a bounded, reproducible report after all local experiment phases finish."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import shutil
import statistics

ROOT=Path(__file__).resolve().parents[1]
from qa_sft_metrics import score,aggregate
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--run',type=Path,default=ROOT/'out/qwen-sft-20261203')
p.add_argument('--output',type=Path,default=ROOT/'training/qa_v1/results/20261203');a=p.parse_args()
read=lambda path:json.loads(path.read_text())
state=read(a.run/'pipeline_state.json')
if state['status']!='complete':raise SystemExit('Experiment not complete; no result is fabricated.')
base=read(a.run/'baseline/summary.json');tuned=read(a.run/'trained/summary.json')
before=[json.loads(l) for l in (a.run/'baseline/outputs.jsonl').read_text().splitlines()]
after=[json.loads(l) for l in (a.run/'trained/outputs.jsonl').read_text().splitlines()]
refs=[json.loads(l) for l in (ROOT/'training/qa_v1/dataset/test.audit.jsonl').read_text().splitlines()]
refmap={r['id']:r for r in refs}
# Apply one final, tested scorer to both sets of saved raw generations.
for summary,rows in [(base,before),(tuned,after)]:
 for r in rows:r['scores']=score(refmap[r['id']],r['output'])
 summary.update(aggregate(rows))
 summary['by_task']={task:aggregate([r for r in rows if r['task']==task]) for task in sorted({r['task'] for r in rows})}
 summary['generation_only_seconds']=sum(x['seconds'] for x in read(a.run/summary['phase']/'batch_stats.json'))
 summary['metric_source_sha256']=hashlib.sha256((ROOT/'scripts/qa_sft_metrics.py').read_bytes()).hexdigest()
bm={r['id']:r for r in before};am={r['id']:r for r in after}
assert len(refs)==base['count']==tuned['count']==200
assert set(bm)==set(am)=={r['id'] for r in refs}
assert all(bm[k]['prompt_sha256']==am[k]['prompt_sha256'] for k in bm)
assert base['batch_size']==tuned['batch_size'] and base['max_output_tokens']==tuned['max_output_tokens']
provenance=read(a.run/'experiment_provenance.json')
assert hashlib.sha256((ROOT/'training/qa_v1/dataset/manifest.json').read_bytes()).hexdigest()==provenance['dataset_manifest_sha256']
assert hashlib.sha256((a.run/'train_config.json').read_bytes()).hexdigest()==provenance['train_config_sha256']
completion=read(a.run/'training_complete.json');events=[json.loads(l) for l in (a.run/'training_events.jsonl').read_text().splitlines()]
initial=next(e['val_loss'] for e in events if e['kind']=='validation')
final=completion['final_validation_loss']
a.output.mkdir(parents=True,exist_ok=True)
for name in ['model_provenance.json','experiment_provenance.json','train_config.json','token_preflight.json','training_complete.json','training_events.jsonl','requirements.lock.txt','runner_patch_before_training.json','metric_revision.json','pipeline_state.json']:
 shutil.copy2(a.run/name,a.output/name)
for phase in ['baseline','trained']:
 (a.output/phase).mkdir(exist_ok=True)
 for name in ['summary.json','outputs.jsonl','batch_stats.json']:shutil.copy2(a.run/phase/name,a.output/phase/name)
for phase,summary,rows in [('baseline',base,before),('trained',tuned,after)]:
 (a.output/phase/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
 (a.output/phase/'outputs.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows))
shutil.copy2(ROOT/'scripts/qa_sft_metrics.py',a.output/'qa_sft_metrics.py')
config=read(a.run/'train_config.json');model=read(a.run/'model_provenance.json')
pct=lambda v:'채점 불가' if v is None else f'{100*v:.1f}%'
seconds=lambda s:f'{s/60:.1f}분'
metrics=[('JSON 형식 준수율','json_valid_rate'),('근거 ID 정확 일치율','citation_exact_rate'),
 ('정답 코드 표현식 포함률','quoted_reference_expression_recall'),('명시한 코드 표현식의 근거 일치율','quoted_expression_support_precision'),
 ('표현식 채점 가능 답변 비율','expression_scoring_coverage'),('근거 부족 사례의 판단 보류 성공률','correct_refusal_rate'),
 ('3~6줄 출력 형식 준수율','bullet_format_rate')]
lines=['# Qwen3 8B 로컬 LoRA 파일럿 결과 · 2026-12-03','',
 '학습 1,000건을 1에포크 학습하고, 학습에 사용하지 않은 Django 질문 200건으로 원본과 학습 후 모델을 비교했습니다. 모든 답변은 실제 로컬 GPU 추론 결과입니다. 모델 답변의 자동 규칙 점수이며, 사람이나 별도 LLM이 판정한 전체 의미적 정확성·근거 충실도 점수는 아닙니다.','',
 '## 실험 조건','',f'- 모델: `{model["repository"]}` · 리비전 `{model["revision"]}`',
 '- 장비: Apple M3 Pro GPU 14코어 · 통합 메모리 36GB · MLX 4비트 모델',
 f'- 학습: 마지막 {config["num_layers"]}개 레이어 LoRA · rank {config["lora_parameters"]["rank"]} · 학습률 {config["learning_rate"]} · 배치 {config["batch_size"]} × {config["iters"]}회 = 1,000개',
 '- 학습은 assistant 정답 토큰에만 손실 적용. 모든 데이터의 non-thinking 입력·정답 접두사 일치 확인. 시퀀스 잘림 없음.',
 '- 학습 6개 프로젝트 / 검증 Rich 200건 / 최종 평가 Django 200건. 평가 정답은 모델 입력에서 제외했습니다.',
 f'- 생성 조건: greedy(temperature 0), thinking 비활성, 배치 {base["batch_size"]}, 출력 최대 {base["max_output_tokens"]}토큰, JSON 문법 강제 디코딩 없음',
 '- 원본·학습 후의 질문 토큰 해시와 ID 200쌍이 일치합니다. 평가 결과로 학습 설정을 재조정하지 않았습니다.',
 '- 기존 Ollama 모델과 다른 양자화·실행 엔진이며, 학습 후 어댑터는 병합하지 않고 로드했습니다. 이번 전후 비교는 동일 MLX 모델·엔진 조건이며 Ollama 운영 성능을 직접 증명하지 않습니다. 특히 현재 앱은 JSON 문법 강제를 사용하므로 여기의 원본 형식 준수율을 앱의 실패율로 해석하면 안 됩니다.','',
 '## 자동 평가 결과','','| 지표 | 원본 | 학습 후 |','|---|---:|---:|']
for label,key in metrics:lines.append(f'| {label} | {pct(base[key])} | {pct(tuned[key])} |')
lines += ['',f'- 검증용 답변 토큰 손실(NLL): **{initial:.4f} → {final:.4f}**. 입력 토큰을 제외한 기준입니다.',
 f'- 출력 상한에 도달한 답변: 원본 {base["truncated_outputs"]}개 / 학습 후 {tuned["truncated_outputs"]}개.','',
 '## 속도와 자원','','| 항목 | 원본 평가 | 학습 후 평가 |','|---|---:|---:|',
 f'| 200건 평가 시간(로드·워밍업 제외) | {seconds(base["evaluation_seconds"])} | {seconds(tuned["evaluation_seconds"])} |',
 f'| 배치 생성 시간 합계(채점·파일 저장 제외) | {seconds(base["generation_only_seconds"])} | {seconds(tuned["generation_only_seconds"])} |',
 f'| 총 생성 토큰 | {base["total_generated_tokens"]:,} | {tuned["total_generated_tokens"]:,} |',
 f'| 벽시계 기준 생성 토큰/초 | {base["aggregate_output_tokens_per_wall_second"]:.2f} | {tuned["aggregate_output_tokens_per_wall_second"]:.2f} |',
 f'| 프로세스 GPU 메모리 최고값 | {base["peak_memory_gb"]:.2f}GB | {tuned["peak_memory_gb"]:.2f}GB |','',
 f'학습과 검증에 걸린 시간(모델 로드 제외): **{seconds(completion["elapsed_seconds"])}**. 전체 파이프라인 시간: **{seconds(state["elapsed_seconds"])}**. 속도에는 답변 길이와 열·시스템 부하가 영향을 줍니다. 반복 실행한 통계적 속도 검증이나 사용자 한 명의 응답 지연 측정은 아닙니다.','',
 '## 지표를 읽는 방법','',
 '- **정답 코드 표현식 포함률:** 기준 답변의 식별자·표현식 중 모델의 인라인 코드·코드 블록·명시적 return/raise 문에서 찾은 표현식에 나타난 비율. 매개변수 이름은 일반 문장에 쓴 경우도 인정합니다. AST로 공백·괄호 차이를 정규화합니다. 매개변수 종류·기본값의 매개변수 연결 관계와 자연어 전체의 의미는 판정하지 않습니다.',
 '- **명시한 코드 표현식의 근거 일치율:** 모델이 명시한 파싱 가능한 Python 표현식과 매개변수 이름 중 제공된 코드 AST에 존재하는 비율. 근거의 다른 위치에 존재하는 표현식도 인정하므로 올바른 실행 조건이나 설명 문맥을 보증하지 않습니다.',
 '- 코드로 식별할 수 없는 자연어로 올바르게 설명한 답변은 표현식 점수에서 누락될 수 있습니다. 반대로 근거 표현식을 인용하면서 틀린 자연어를 덧붙인 경우도 완전히 잡지 못합니다. 이 수치를 전체 사실 정확성·전체 근거 충실도라고 부르면 안 됩니다.',
 '- **근거 ID 일치:** 전달한 실제 근거 ID를 반환했는지 확인합니다. 답변 내용이 옳다는 뜻은 아닙니다.',
 '- **판단 보류:** 선언부만 제공한 사례에서 본문을 알 수 없다고 말하고, 근거에 없는 코드 표현식을 추가하지 않았는지 규칙으로 확인합니다.',
 '- 사전학습에서 공개 프로젝트를 보지 않았다는 보장은 없습니다. 템플릿 기반의 짧은 구문 설명 실험이며 프로젝트 설계·전체 실행 흐름으로 일반화할 수 없습니다.','',
 '## 유형별 정답 표현식 재현율','','| 유형 | 건수 | 원본 | 학습 후 |','|---|---:|---:|---:|']
for task in sorted(base['by_task']):
 b,t=base['by_task'][task],tuned['by_task'][task];lines.append(f'| {task} | {b["count"]} | {pct(b["quoted_reference_expression_recall"])} | {pct(t["quoted_reference_expression_recall"])} |')
lines += ['','## 파일과 재현','',
 '- 원본/학습 후 전체 답변: `baseline/outputs.jsonl`, `trained/outputs.jsonl`',
 '- 학습 이벤트: `training_events.jsonl`, 최종 학습 설정: `train_config.json`',
 '- 모델 리비전·데이터 해시·환경 패키지: `model_provenance.json`, `experiment_provenance.json`, `requirements.lock.txt`',
 '- 어댑터 가중치: 저장소 루트의 `out/qwen-sft-20261203/adapters/` (기본 모델 가중치는 포함하지 않음)',
 '- 실행 코드: `scripts/run_qa_experiment.py`, `scripts/run_qa_sft_mlx.py`, `scripts/qa_sft_metrics.py`',
 '- 초기 채점기의 코드 블록·일반 return 문 미인식은 규칙 테스트로 보정하고, 저장된 원본과 학습 후 답변 모두에 같은 최종 채점기를 다시 적용했습니다. `metric_revision.json`에 기록했습니다.',
 '- 학습 callback 보존을 위해 원본 평가 이후 학습 호출부만 수정했습니다. `runner_patch_before_training.json`에 기록했으며 평가 함수의 AST가 동일한 것을 확인했습니다.','']
(a.output/'RESULTS_KO.md').write_text('\n'.join(lines))
examples=['# 전후 답변 예시','', '유형별 ID가 가장 작은 사례를 고정 선택했습니다. 개선 사례만 고른 목록이 아닙니다.','']
for task in sorted({r['metadata']['task'] for r in refs}):
 r=min((r for r in refs if r['metadata']['task']==task),key=lambda r:r['id'])
 examples += ['## '+task,'',r['messages'][2]['content'],'','### 원본','',bm[r['id']]['output'],'','### 학습 후','',am[r['id']]['output'],'']
(a.output/'EXAMPLES_KO.md').write_text('\n'.join(examples))
print(a.output/'RESULTS_KO.md')
