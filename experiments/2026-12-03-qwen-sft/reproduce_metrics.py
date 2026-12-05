"""Recheck archived data and recompute scores without GPU, models, or network."""
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import zipfile

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE/'results'))
from qa_sft_metrics import aggregate,score

def read(path):return json.loads(path.read_text())
def sha(data):return hashlib.sha256(data).hexdigest()
def module(path,name):
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def verify():
    # Verify public copies against their recorded bytes; originals of path-redacted files are not reconstructed.
    for rel,item in read(HERE/'original_artifact_hashes.json').items():
        assert sha((HERE/rel).read_bytes())==item['stored_sha256'],rel
    archive=HERE/'data/knitcode-qa-v1-20261203.zip'
    prefix='knitcode-qa-v1/dataset/'
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)/'dataset';folder.mkdir()
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            for info in z.infolist():
                if not info.filename.startswith(prefix) or info.is_dir():continue
                relative=Path(info.filename[len(prefix):]);target=(folder/relative).resolve()
                assert target.is_relative_to(folder.resolve()),'Unsafe archive path'
                target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(z.read(info))
        validator=module(HERE/'source/scripts/prepare_qa_training.py','qa_evidence_validator')
        validation=validator.verify(folder)
        provenance=read(HERE/'results/experiment_provenance.json')
        assert sha((folder/'manifest.json').read_bytes())==provenance['dataset_manifest_sha256']
        refs={r['id']:r for r in map(json.loads,(folder/'test.audit.jsonl').read_text().splitlines())}
        observed={};summary={}
        for phase in ['baseline','trained']:
            rows=[json.loads(line) for line in (HERE/'results'/phase/'outputs.jsonl').read_text().splitlines()]
            assert len(rows)==len(refs)==200
            assert {r['id'] for r in rows}==set(refs)
            for r in rows:r['scores']=score(refs[r['id']],r['output'])
            measured=aggregate(rows);saved=read(HERE/'results'/phase/'summary.json')
            for key,value in measured.items():
                if isinstance(value,float):assert abs(saved[key]-value)<1e-12,(phase,key)
                else:assert saved[key]==value,(phase,key)
            observed[phase]={r['id']:r for r in rows};summary[phase]=measured
        assert all(observed['baseline'][k]['prompt_sha256']==observed['trained'][k]['prompt_sha256'] for k in refs)
        index=read(HERE/'original_artifact_hashes.json')
        assert index['results/train_config.json']['original_sha256']==provenance['train_config_sha256']
        assert sha((HERE/'source/scripts/runner_at_baseline.py').read_bytes())==provenance['scripts']['run_qa_sft_mlx.py']
        assert sha((HERE/'source/scripts/metrics_at_baseline.py').read_bytes())==provenance['scripts']['qa_sft_metrics.py']
        assert sha((HERE/'results/qa_sft_metrics.py').read_bytes())==read(HERE/'results/metric_revision.json')['final_sha256']
        result={'passed':True,'dataset_validation':validation,'paired_test_prompts':200,
                'summary_recomputation':'matched','baseline_code_provenance':'matched',
                'weights_and_inference_rerun':False,
                'baseline_reference_expression_recall':summary['baseline']['quoted_reference_expression_recall'],
                'trained_reference_expression_recall':summary['trained']['quoted_reference_expression_recall']}
        print(json.dumps(result,ensure_ascii=False,indent=2))
        return result

if __name__=='__main__':verify()
