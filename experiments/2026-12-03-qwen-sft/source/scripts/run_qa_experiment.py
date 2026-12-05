"""Run the fixed before/train/after sequence. No test-driven hyperparameter search."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import time

ROOT=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--python',required=True);p.add_argument('--run',type=Path,default=ROOT/'out/qwen-sft-20261203')
p.add_argument('--batch',type=int,default=8)
a=p.parse_args();a.run.mkdir(parents=True,exist_ok=True)
started=time.time()
manifest=ROOT/'training/qa_v1/dataset/manifest.json'
provenance={'dataset_manifest_sha256':hashlib.sha256(manifest.read_bytes()).hexdigest(),
            'train_config_sha256':hashlib.sha256((a.run/'train_config.json').read_bytes()).hexdigest(),
            'scripts':{name:hashlib.sha256((ROOT/'scripts'/name).read_bytes()).hexdigest()
                       for name in ['run_qa_sft_mlx.py','qa_sft_metrics.py','run_qa_experiment.py']}}
(a.run/'experiment_provenance.json').write_text(json.dumps(provenance,indent=2)+'\n')
for phase in ['baseline','train','trained']:
 state={'phase':phase,'status':'running','elapsed_seconds':time.time()-started}
 (a.run/'pipeline_state.json').write_text(json.dumps(state,indent=2)+'\n')
 print(json.dumps(state),flush=True)
 command=[a.python,str(ROOT/'scripts/run_qa_sft_mlx.py'),'--phase',phase,'--run',str(a.run.resolve()),'--batch',str(a.batch)]
 with (a.run/(phase+'.log')).open('w') as log:
  result=subprocess.run(command,cwd=ROOT,stdout=log,stderr=subprocess.STDOUT)
 if result.returncode:
  state.update(status='failed',returncode=result.returncode)
  (a.run/'pipeline_state.json').write_text(json.dumps(state,indent=2)+'\n')
  raise SystemExit(result.returncode)
state={'phase':'complete','status':'complete','elapsed_seconds':time.time()-started}
(a.run/'pipeline_state.json').write_text(json.dumps(state,indent=2)+'\n');print(json.dumps(state),flush=True)
