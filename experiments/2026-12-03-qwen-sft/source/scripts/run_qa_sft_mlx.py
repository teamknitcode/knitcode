"""Reproducible local Qwen3-8B QLoRA pilot. Run phases separately for resumability."""
import argparse
from dataclasses import asdict
import hashlib
import json
import os
import math
from pathlib import Path
import sys
import time
import types

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from qa_sft_metrics import score,aggregate


def patched_tokenizer(tokenizer):
    apply=tokenizer.apply_chat_template
    def non_thinking(*a,**kw):
        kw.setdefault('enable_thinking',False)
        return apply(*a,**kw)
    tokenizer.apply_chat_template=non_thinking
    return tokenizer


def load_model(base,adapter=None):
    from mlx_lm import load
    model,tokenizer=load(str(base),adapter_path=str(adapter) if adapter else None,trust_remote_code=False)
    return model,patched_tokenizer(tokenizer)


def evaluate(args):
    import mlx.core as mx
    from mlx_lm.generate import batch_generate
    mx.random.seed(20261203)
    directory=args.run/args.phase;directory.mkdir(parents=True,exist_ok=True)
    records=[json.loads(l) for l in (args.data/'test.audit.jsonl').read_text().splitlines()]
    if args.limit:records=records[:args.limit]
    model,tokenizer=load_model(args.run/'base-model',args.run/'adapters' if args.phase=='trained' else None)
    prompts=[tokenizer.apply_chat_template(r['messages'][:-1],add_generation_prompt=True,tokenize=True,return_dict=False) for r in records]
    # Same warmup and decoding conditions for both phases; no reference answer is sent.
    batch_generate(model,tokenizer,[prompts[0]],max_tokens=8,completion_batch_size=1,prefill_batch_size=1)
    results=[];batch_stats=[];started=time.perf_counter()
    for start in range(0,len(records),args.batch):
        subset=records[start:start+args.batch];encoded=prompts[start:start+args.batch]
        tic=time.perf_counter()
        answer=batch_generate(model,tokenizer,encoded,max_tokens=args.max_tokens,
                              completion_batch_size=args.batch,prefill_batch_size=args.batch,return_token_ids=True)
        duration=time.perf_counter()-tic
        for r,tokens,text,prompt in zip(subset,answer.token_ids,answer.texts,encoded):
            results.append({'id':r['id'],'task':r['metadata']['task'],'project':r['metadata']['project'],
                'prompt_sha256':hashlib.sha256(json.dumps(prompt).encode()).hexdigest(),
                'prompt_tokens':len(prompt),'generated_tokens':len(tokens),'hit_token_limit':len(tokens)>=args.max_tokens,
                'batch_amortized_seconds':duration/len(subset),'output':text,'scores':score(r,text)})
        batch_stats.append({'start':start,'count':len(subset),'seconds':duration,
                            'prompt_tps':answer.stats.prompt_tps,'generation_tps':answer.stats.generation_tps})
        (directory/'outputs.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in results))
        print(json.dumps({'phase':args.phase,'done':len(results),'total':len(records),'seconds':round(time.perf_counter()-started,1)},ensure_ascii=False),flush=True)
        mx.clear_cache()
    elapsed=time.perf_counter()-started
    summary=aggregate(results)
    summary.update({'phase':args.phase,'evaluation_seconds':elapsed,'total_generated_tokens':sum(r['generated_tokens'] for r in results),
                    'aggregate_output_tokens_per_wall_second':sum(r['generated_tokens'] for r in results)/elapsed,
                    'peak_memory_gb':mx.get_peak_memory()/1e9,'max_output_tokens':args.max_tokens,'batch_size':args.batch,
                    'truncated_outputs':sum(r['hit_token_limit'] for r in results),'thinking':False,'temperature':0,
                    'json_schema_constrained_decoding':False,
                    'by_task':{task:aggregate([r for r in results if r['task']==task]) for task in sorted({r['task'] for r in results})},
                    'metric_scope':'Quoted expression matching/support and protocol adherence; not full semantic accuracy or full answer faithfulness.'})
    (directory/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
    (directory/'batch_stats.json').write_text(json.dumps(batch_stats,indent=2)+'\n')


def train(args):
    import mlx_lm.lora as lora
    from mlx_lm.tuner.callbacks import TrainingCallback
    config=json.loads((args.run/'train_config.json').read_text())
    model,tokenizer=load_model(args.run/'base-model')
    lora.np.random.seed(config['seed'])
    settings=types.SimpleNamespace(**config)
    train_set,valid_set,_=lora.load_dataset(settings,tokenizer)
    class Report(TrainingCallback):
        def emit(self,kind,info):
            with (args.run/'training_events.jsonl').open('a') as f:
                f.write(json.dumps({'kind':kind,'elapsed_seconds':time.perf_counter()-started,**info})+'\n')
            print(json.dumps({'kind':kind,**info}),flush=True)
        def on_train_loss_report(self,info):self.emit('train',info)
        def on_val_loss_report(self,info):self.emit('validation',info)
    started=time.perf_counter()
    lora.train_model(settings,model,train_set,valid_set,training_callback=Report())
    final_loss=lora.evaluate(model=model,dataset=lora.CacheDataset(valid_set),batch_size=config['batch_size'],num_batches=-1,max_seq_length=config['max_seq_length'])
    Report().emit('final_validation',{'val_loss':final_loss,'perplexity':math.exp(final_loss)})
    (args.run/'training_complete.json').write_text(json.dumps({'elapsed_seconds':time.perf_counter()-started,'samples':1000,'epochs':1,'final_validation_loss':final_loss,'config':config},indent=2)+'\n')


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--phase',choices=['baseline','train','trained'],required=True)
    p.add_argument('--run',type=Path,default=ROOT/'out/qwen-sft-20261203');p.add_argument('--data',type=Path,default=ROOT/'training/qa_v1/dataset')
    p.add_argument('--batch',type=int,default=4);p.add_argument('--max-tokens',type=int,default=768);p.add_argument('--limit',type=int)
    args=p.parse_args();train(args) if args.phase=='train' else evaluate(args)
