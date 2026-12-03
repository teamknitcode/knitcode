"""Read-only live status for the local QA fine-tuning run."""
import argparse
import json
from pathlib import Path
import time
p=argparse.ArgumentParser();p.add_argument('--run',type=Path,default=Path(__file__).resolve().parents[1]/'out/qwen-sft-20261203');a=p.parse_args()
state=json.loads((a.run/'pipeline_state.json').read_text());phase=state['phase']
if phase=='train':
 events_path=a.run/'training_events.jsonl';events=[json.loads(l) for l in events_path.read_text().splitlines()] if events_path.exists() else []
 steps=[e for e in events if e['kind']=='train'];step=steps[-1]['iteration'] if steps else 0
 message=f'학습 {step}/500배치 ({step/5:.0f}%) · 검증 포함 진행 중'
 if step==500:message='500/500배치 학습 완료 · 최종 검증 손실 계산 중'
elif phase in ['baseline','trained']:
 path=a.run/phase/'outputs.jsonl';count=len(path.read_text().splitlines()) if path.exists() else 0
 message=('원본 평가' if phase=='baseline' else '학습 후 생성 평가')+f' {count}/200건'
else:message='전체 학습·평가 '+state['status']
if state['status']=='failed':message+=' · 실패: 로그 확인 필요'
print(message)
