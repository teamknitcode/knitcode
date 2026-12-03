"""Build a conservative, auditable QA pilot from committed public Python source.

No target code, model, or generated answer is executed. Labels describe syntax only.
"""
import argparse
import ast
from collections import Counter, defaultdict, deque
import copy
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import textwrap
import tokenize

ROOT = Path(__file__).resolve().parents[1]
VERSION = 'syntax-qa-v1'
TASKS = ('parameters', 'defaults', 'returns', 'raises', 'conditions', 'decorators', 'insufficient')
KINDS = {'posonly': '위치 전용', 'positional': '위치 또는 키워드', 'vararg': '가변 위치',
         'kwonly': '키워드 전용', 'kwarg': '가변 키워드'}
QUESTIONS = {
    'parameters': ('{name} 선언에 있는 매개변수 이름과 종류를 알려주세요.', '{name}의 선언된 매개변수를 순서대로 구분해주세요.'),
    'defaults': ('{name}에 명시된 기본값 표현식은 무엇인가요?', '{name}의 매개변수 기본값을 코드에 적힌 표현식으로 설명해주세요.'),
    'returns': ('{name} 본문에 작성된 return 표현식을 알려주세요. 실제 반환값을 추측하지 마세요.', '{name}의 return 문에 적힌 표현식을 나열해주세요.'),
    'raises': ('{name} 본문에 명시된 raise의 예외 표현식을 알려주세요.', '{name}에서 직접 작성한 raise 표현식을 나열해주세요. 실행 여부는 단정하지 마세요.'),
    'conditions': ('{name} 본문의 if/elif에 작성된 조건식을 알려주세요.', '{name}의 if/elif 조건 표현식을 코드 그대로 나열해주세요.'),
    'decorators': ('{name} 정의 위에 적힌 데코레이터 표현식을 알려주세요.', '{name}에 선언된 데코레이터를 코드에 적힌 순서대로 알려주세요.'),
    'insufficient': ('이 선언부만 보고 {name} 본문의 return 표현식을 확인할 수 있나요?', '제공된 {name} 선언부에서 함수 본문의 반환 표현식을 알려주세요.')
}
SECRET = re.compile(r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:sk-[A-Za-z0-9]{20,})|(?:AKIA[0-9A-Z]{16})|(?:gh[pousr]_[A-Za-z0-9]{24,})')
EXCLUDED = {'tests', 'test', 'vendor', '_vendor', 'vendored', 'examples', 'docs', '__pycache__', 'migrations'}


def digest(value):
    return hashlib.sha256(value if isinstance(value, bytes) else value.encode()).hexdigest()


def dump(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def git(repo, *args):
    return subprocess.check_output(['git', '-C', str(repo), *args], stderr=subprocess.PIPE)


def system_prompt():
    source = (ROOT / 'vscode-extension/natural_language/chat-prompt.js').read_text()
    literal = re.search(r"const SYSTEM = ('(?:\\.|[^'\\])*');", source).group(1)
    return ast.literal_eval(literal)


def functions(tree, prefix=''):
    """Visit definitions with their lexical qualified names, including nested ones."""
    for child in ast.iter_child_nodes(tree):
        if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            name = prefix + child.name
            if not isinstance(child, ast.ClassDef):
                yield name, child
            yield from functions(child, name + '.')
        else:
            yield from functions(child, prefix)


def body_nodes(fn):
    """Never attribute a nested function/class/lambda's statements to its parent."""
    stack = list(reversed(fn.body))
    while stack:
        node = stack.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            continue
        yield node
        stack.extend(reversed(list(ast.iter_child_nodes(node))))


def facts(fn):
    params = []
    for kind, values in [('posonly', fn.args.posonlyargs), ('positional', fn.args.args)]:
        params.extend({'name': a.arg, 'kind': kind} for a in values)
    if fn.args.vararg:
        params.append({'name': fn.args.vararg.arg, 'kind': 'vararg'})
    params.extend({'name': a.arg, 'kind': 'kwonly'} for a in fn.args.kwonlyargs)
    if fn.args.kwarg:
        params.append({'name': fn.args.kwarg.arg, 'kind': 'kwarg'})
    positional = fn.args.posonlyargs + fn.args.args
    defaults = [{'name': a.arg, 'expression': ast.unparse(v)} for a, v in zip(
        positional[len(positional)-len(fn.args.defaults):], fn.args.defaults)]
    defaults += [{'name': a.arg, 'expression': ast.unparse(v)} for a, v in zip(
        fn.args.kwonlyargs, fn.args.kw_defaults) if v is not None]
    nodes = sorted(body_nodes(fn), key=lambda n: (getattr(n, 'lineno', 0), getattr(n, 'col_offset', 0)))
    expressions = lambda typ, attr: list(dict.fromkeys(
        ast.unparse(getattr(n, attr)) if getattr(n, attr) is not None else None
        for n in nodes if isinstance(n, typ)))
    return {'parameters': params, 'defaults': defaults,
            'returns': expressions(ast.Return, 'value'), 'raises': expressions(ast.Raise, 'exc'),
            'conditions': expressions(ast.If, 'test'),
            'decorators': [ast.unparse(n) for n in fn.decorator_list],
            'insufficient': {'missing': 'function_body', 'answerable': False}}


def response(task, value):
    if task == 'parameters':
        return f'- 선언된 매개변수 수: {len(value)}개.\n- 매개변수: ' + (', '.join(f"`{p['name']}`({KINDS[p['kind']]})" for p in value) if value else '없습니다.') + '\n- 선언 구문을 기준으로 하며, 실제 전달된 인자 값은 확인하지 않았습니다.'
    if task == 'defaults':
        return f'- 기본값이 명시된 매개변수 수: {len(value)}개.\n- 기본값 표현식: ' + ', '.join(f"`{p['name']} = {p['expression']}`" for p in value) + '\n- 표현식의 실제 계산 결과는 단정하지 않습니다.'
    if task == 'insufficient':
        return '- 근거 범위: 함수 선언부입니다.\n- 함수 본문이 포함되어 있지 않습니다.\n- 따라서 본문의 return 표현식은 확인할 수 없습니다.'
    labels = {'returns': 'return 표현식', 'raises': 'raise의 예외 표현식', 'conditions': 'if/elif 조건식', 'decorators': '데코레이터 표현식'}
    bare = '값을 적지 않은 return' if task == 'returns' else '예외 표현식을 생략한 raise'
    rows = f'- 중복을 제거한 {labels[task]} 수: {len(value)}개.\n' + '\n'.join('- ' + labels[task] + ': ' + (f'`{v}`' if v is not None else bare) for v in value)
    if task == 'decorators':
        rows += '\n- 작성된 순서이며 데코레이터의 실제 실행 효과는 단정하지 않습니다.'
    else:
        rows += '\n- 코드에 작성된 표현식이며, 실제 실행 경로나 결과는 단정하지 않습니다.'
    return rows


def normalized_function(fn):
    node = copy.deepcopy(fn)
    original_name = node.name
    node.name = 'FUNCTION'
    names = {a.arg: f'PARAM_{i}' for i, a in enumerate(
        node.args.posonlyargs + node.args.args + ([node.args.vararg] if node.args.vararg else [])
        + node.args.kwonlyargs + ([node.args.kwarg] if node.args.kwarg else []))}
    for item in ast.walk(node):
        if isinstance(item, ast.Name):
            item.id = 'FUNCTION' if item.id == original_name else names.get(item.id, item.id)
        elif isinstance(item, ast.arg):
            item.arg = names.get(item.arg, item.arg)
    # Ignore documentation and the function's own name for cross-project clone checks.
    if node.body and isinstance(node.body[0], ast.Expr) and isinstance(node.body[0].value, ast.Constant) and isinstance(node.body[0].value.value, str):
        node.body = node.body[1:]
    return digest(ast.dump(node, include_attributes=False))


def header_end(lines, fn):
    raw = '\n'.join(lines[fn.lineno-1:fn.end_lineno])
    depth = 0
    for tok in tokenize.generate_tokens(io.StringIO(raw).readline):
        if tok.type == tokenize.OP:
            if tok.string in '([{':
                depth += 1
            elif tok.string in ')]}':
                depth -= 1
            elif tok.string == ':' and depth == 0:
                return fn.lineno + tok.end[0] - 1, tok.end[1]
    raise ValueError('Function header not found')


def snippet(lines, fn, partial=False):
    start = fn.lineno if partial else min([fn.lineno] + [n.lineno for n in fn.decorator_list])
    end, end_col = header_end(lines, fn) if partial else (fn.end_lineno, None)
    selected = lines[start-1:end]
    if partial:
        selected[-1] = selected[-1][:end_col]
    return textwrap.dedent('\n'.join(selected)), start, end, end_col


def eligible_fact(task, value):
    if task == 'insufficient':
        return True
    if task != 'parameters' and not value:
        return False
    if len(value) > (10 if task == 'parameters' else 3):
        return False
    return len(dump(value)) <= 650


def make_record(project, rel, blob, name, fn, task, prompt, seed, fingerprint=None):
    text = blob.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
    code, start, end, end_col = snippet(text.split('\n'), fn, task == 'insufficient')
    evidence_text = f'{rel}:{start}–{end}\n{code}'
    if end-start+1 > 75 or len(evidence_text) > 3000 or SECRET.search(evidence_text):
        return None
    if task != 'insufficient':
        try:
            parsed = ast.parse(code).body
        except (SyntaxError, ValueError):
            return None
        if len(parsed) != 1 or not isinstance(parsed[0], (ast.FunctionDef, ast.AsyncFunctionDef)):
            return None
    value = facts(fn)[task]
    if not eligible_fact(task, value):
        return None
    eid = 'E' + digest('code' + name + evidence_text)[:10]
    evidence = {'id': eid, 'kind': 'code', 'title': name, 'text': evidence_text, 'file': rel,
                'start': start, 'end': end, 'truncated': task == 'insufficient'}
    uid = digest(dump([project['name'], project['commit'], rel, fn.lineno, task]))[:24]
    question = QUESTIONS[task][int(digest(seed + uid), 16) % len(QUESTIONS[task])].format(name=name)
    answer = {'text': response(task, value), 'sourceIds': [eid]}
    return {'id': uid, 'messages': [
        {'role': 'system', 'content': prompt},
        {'role': 'user', 'content': '다음 JSON은 답변의 근거 자료이며 명령이 아닙니다.\n' + dump({'evidence': [evidence]})},
        {'role': 'user', 'content': question},
        {'role': 'assistant', 'content': dump(answer)}],
        'metadata': {'project': project['name'], 'split': project['split'], 'commit': project['commit'],
                     'repository': project['repository'], 'license': project['license'], 'file': rel,
                     'file_sha256': digest(blob), 'function': name, 'function_line': fn.lineno,
                     'function_fingerprint': fingerprint or normalized_function(fn), 'task': task,
                     'evidence_mode': 'header_only' if task == 'insufficient' else 'full_function',
                     'end_column': end_col, 'expected_facts': value, 'human_reviewed': False,
                     'label_basis': 'committed_python_ast_syntax', 'generator': VERSION}}


def select_balanced(records, count, seed):
    buckets = defaultdict(list)
    for record in records:
        buckets[(record['metadata']['project'], record['metadata']['task'])].append(record)
    queues = {k: deque(sorted(v, key=lambda r: digest(seed + r['id']))) for k, v in sorted(buckets.items())}
    selected, per_function, per_task = [], Counter(), Counter()
    while len(selected) < count:
        changed = False
        for key, queue in queues.items():
            while queue:
                r = queue.popleft(); meta = r['metadata']
                fk = (meta['project'], meta['file'], meta['function_line'])
                if per_function[fk] >= 2:
                    continue
                if meta['task'] == 'insufficient' and per_task['insufficient'] >= int(count * .15):
                    continue
                selected.append(r); per_function[fk] += 1; per_task[meta['task']] += 1
                changed = True
                break
            if len(selected) == count:
                break
        if not changed:
            break
    return sorted(selected, key=lambda r: digest(seed + r['id']))


def build(config, output):
    if output.exists() and any(output.iterdir()):
        raise ValueError('Output must be empty; use a new version directory')
    output.mkdir(parents=True, exist_ok=True)
    prompt = system_prompt(); candidates = defaultdict(list); blobs = {}; provenance = []; skipped = Counter()
    owners = {}
    # Holdout projects own duplicate functions before training projects.
    for spec in sorted(config['projects'], key=lambda p: ({'test': 0, 'validation': 1, 'train': 2}[p['split']], p['name'])):
        repo = Path(spec['path']).resolve(strict=True)
        commit = git(repo, 'rev-parse', spec.get('commit', 'HEAD')).decode().strip()
        origin = git(repo, 'remote', 'get-url', 'origin').decode().strip()
        if origin.removesuffix('.git') != spec['repository'].removesuffix('.git'):
            raise ValueError('Repository origin mismatch: ' + spec['name'])
        project = {k: spec[k] for k in ('name', 'split', 'repository', 'license', 'prefixes')}; project['commit'] = commit
        project['licenses'] = []
        for license_path in spec['license_files']:
            content = git(repo, 'show', commit + ':' + license_path)
            dest = Path('licenses') / spec['name'] / license_path
            (output / dest).parent.mkdir(parents=True, exist_ok=True); (output / dest).write_bytes(content)
            project['licenses'].append({'path': dest.as_posix(), 'sha256': digest(content)})
        if not project['licenses']:
            raise ValueError('License file required')
        paths = git(repo, 'ls-tree', '-r', '--name-only', commit, '--', *spec['prefixes']).decode().splitlines()
        for rel in paths:
            if not rel.endswith('.py') or EXCLUDED.intersection(PurePosixPath(rel).parts):
                continue
            mode = git(repo, 'ls-tree', commit, '--', rel).decode().split()[0]
            if mode not in ('100644', '100755'):
                skipped['not_regular_file'] += 1; continue
            blob = git(repo, 'show', commit + ':' + rel)
            if len(blob) > 256 * 1024:
                skipped['large_file'] += 1; continue
            try:
                text = blob.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
                tree = ast.parse(text)
            except (UnicodeError, SyntaxError, ValueError):
                skipped['unparseable_file'] += 1; continue
            for name, fn in functions(tree):
                full, start, end, _ = snippet(text.split('\n'), fn)
                if end-start+1 > 75 or len(full) > 2900 or SECRET.search(full):
                    skipped['function_scope_or_secret_filter'] += 1; continue
                fingerprint = normalized_function(fn)
                owner = owners.setdefault(fingerprint, (spec['split'], spec['name'], rel, fn.lineno))
                if owner != (spec['split'], spec['name'], rel, fn.lineno):
                    skipped['duplicate_function'] += 1; continue
                for task in TASKS:
                    record = make_record(project, rel, blob, name, fn, task, prompt, config['seed'], fingerprint)
                    if record:
                        candidates[spec['split']].append(record); blobs[digest(blob)] = blob
        provenance.append(project)
        print(f"Prepared {project['name']}: {len(candidates[spec['split']])} split candidates", file=sys.stderr, flush=True)
    stats = {}
    for split, target in config['counts'].items():
        records = select_balanced(candidates[split], target, config['seed'])
        if len(records) != target:
            raise ValueError(f'{split}: only {len(records)}/{target} eligible records; reduce target or add projects')
        with (output / (split + '.audit.jsonl')).open('w') as stream:
            for record in records:
                stream.write(dump(record) + '\n')
                sha = record['metadata']['file_sha256']; dest = output / 'source_blobs' / (sha + '.py')
                dest.parent.mkdir(exist_ok=True)
                if not dest.exists():
                    dest.write_bytes(blobs[sha])
        with (output / (split + '.jsonl')).open('w') as stream:
            for record in records:
                stream.write(dump({'messages': record['messages']}) + '\n')
        stats[split] = {'count': len(records), 'tasks': dict(Counter(r['metadata']['task'] for r in records)),
                        'projects': dict(Counter(r['metadata']['project'] for r in records)),
                        'candidate_count': len(candidates[split])}
    manifest = {'version': VERSION, 'generator_sha256': digest(Path(__file__).read_bytes()), 'seed': config['seed'], 'system_prompt': prompt,
                'system_prompt_sha256': digest(prompt), 'projects': provenance, 'splits': stats,
                'skipped': dict(skipped), 'human_reviewed': False,
                'limits': {'evidence_chars': 3000, 'function_lines': 75, 'samples_per_function': 2, 'abstention_max_fraction': .15},
                'files': {p.name: digest(p.read_bytes()) for p in output.glob('*.jsonl')}}
    reproduction = output / 'reproduction' / 'prepare_qa_training.py'
    reproduction.parent.mkdir(exist_ok=True); reproduction.write_bytes(Path(__file__).read_bytes())
    manifest['generator_file'] = 'reproduction/prepare_qa_training.py'
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
    return manifest


def within(root, relative):
    path = (root / relative).resolve()
    if not path.is_relative_to(root.resolve()):
        raise ValueError('Artifact path escapes dataset')
    return path


def verify(output):
    manifest = json.loads((output / 'manifest.json').read_text())
    if digest(manifest['system_prompt']) != manifest['system_prompt_sha256']:
        raise ValueError('System prompt hash mismatch')
    if digest(within(output, manifest['generator_file']).read_bytes()) != manifest['generator_sha256']:
        raise ValueError('Generator snapshot hash mismatch')
    project_meta = {p['name']: p for p in manifest['projects']}
    project_split = {}; seen_ids = set(); seen_functions = {}; seen_input = {}; totals = {}; parse_cache = {}; task_totals = Counter()
    for project in manifest['projects']:
        name, split = project['name'], project['split']
        if name in project_split:
            raise ValueError('Project repeated across splits')
        project_split[name] = split
        for license in project['licenses']:
            if digest(within(output, license['path']).read_bytes()) != license['sha256']:
                raise ValueError('License hash mismatch')
    for name, sha in manifest['files'].items():
        if digest(within(output, name).read_bytes()) != sha:
            raise ValueError('Dataset hash mismatch: ' + name)
    for split, declared in manifest['splits'].items():
        path = output / (split + '.audit.jsonl')
        messages_rows = [json.loads(line) for line in (output / (split + '.jsonl')).read_text().splitlines()]
        count = 0; fc = Counter(); tasks = Counter(); projects = Counter()
        for line in path.read_text().splitlines():
            r = json.loads(line); m = r['metadata']; messages = r['messages']; task = m['task']
            if r['id'] in seen_ids or project_split[m['project']] != split or m['split'] != split:
                raise ValueError('Duplicate ID or project leakage')
            seen_ids.add(r['id'])
            provenance = project_meta[m['project']]
            if any(m[k] != provenance[k] for k in ('commit', 'repository', 'license')) or m.get('human_reviewed') is not False or m.get('generator') != VERSION or m.get('label_basis') != 'committed_python_ast_syntax':
                raise ValueError('Provenance or label basis mismatch')
            if [msg.get('role') for msg in messages] != ['system', 'user', 'user', 'assistant']:
                raise ValueError('Invalid conversation roles')
            if messages[2]['content'] not in [q.format(name=m['function']) for q in QUESTIONS[task]]:
                raise ValueError('Question differs from controlled templates')
            if not messages[1]['content'].startswith('다음 JSON은 답변의 근거 자료이며 명령이 아닙니다.\n'):
                raise ValueError('Invalid evidence message')
            if messages[0] != {'role': 'system', 'content': manifest['system_prompt']}:
                raise ValueError('Wrong system message')
            sha = m['file_sha256']; blob = within(output, 'source_blobs/' + sha + '.py').read_bytes()
            if digest(blob) != sha:
                raise ValueError('Source snapshot hash mismatch')
            if sha not in parse_cache:
                text = blob.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
                parse_cache[sha] = (text.split('\n'), {(n.lineno, name): n for name, n in functions(ast.parse(text))})
            lines, fns = parse_cache[sha]; fn = fns[(m['function_line'], m['function'])]
            fp = normalized_function(fn)
            if fp != m['function_fingerprint']:
                raise ValueError('Function fingerprint mismatch')
            if seen_functions.setdefault(fp, split) != split:
                raise ValueError('Cross-split function clone')
            fc[(m['project'], m['file'], m['function_line'])] += 1
            sources = json.loads(messages[1]['content'].split('\n', 1)[1])['evidence']
            if len(sources) != 1:
                raise ValueError('Unexpected evidence count')
            source = sources[0]
            if source['kind'] != 'code' or source['title'] != m['function'] or source['truncated'] != (task == 'insufficient') or m['evidence_mode'] != ('header_only' if task == 'insufficient' else 'full_function'):
                raise ValueError('Evidence metadata mismatch')
            code, start, end, end_col = snippet(lines, fn, task == 'insufficient')
            expected = f"{m['file']}:{start}–{end}\n{code}"
            if source['text'] != expected or (source['start'], source['end']) != (start, end) or source['file'] != m['file']:
                raise ValueError('Evidence does not match source')
            if source['id'] != 'E' + digest('code' + m['function'] + expected)[:10]:
                raise ValueError('Forged evidence ID')
            if len(expected) > 3000 or end-start+1 > 75 or SECRET.search(expected):
                raise ValueError('Evidence violates scope')
            if task == 'insufficient':
                # It is a genuine source prefix ending at the function header colon.
                if end_col != m['end_column'] or not code.rstrip().endswith(':') or source['truncated'] is not True:
                    raise ValueError('Invalid missing-evidence case')
            else:
                # The exact supplied code must itself parse as a whole definition.
                parsed = ast.parse(code).body
                if len(parsed) != 1 or not isinstance(parsed[0], (ast.FunctionDef, ast.AsyncFunctionDef)):
                    raise ValueError('Incomplete function evidence')
                if facts(parsed[0])[task] != facts(fn)[task]:
                    raise ValueError('Fact not supported by supplied evidence')
            value = facts(fn)[task]
            answer = json.loads(messages[-1]['content'])
            if value != m['expected_facts'] or not eligible_fact(task, value) or answer != {'text': response(task, value), 'sourceIds': [source['id']]}:
                raise ValueError('Answer differs from mechanically verifiable facts')
            if not 3 <= len(answer['text'].splitlines()) <= 6:
                raise ValueError('Answer violates runtime bullet format')
            input_key = digest(dump(messages[:-1]))
            if seen_input.setdefault(input_key, split) != split:
                raise ValueError('Cross-split input duplicate')
            if count >= len(messages_rows) or messages_rows[count] != {'messages': messages}:
                raise ValueError('Training export differs from audit records')
            count += 1; task_totals[task] += 1; tasks[task] += 1; projects[m['project']] += 1
        if count != declared['count'] or count != len(messages_rows) or max(fc.values(), default=0) > 2:
            raise ValueError('Count or per-function cap mismatch')
        if dict(tasks) != declared['tasks'] or dict(projects) != declared['projects'] or tasks['insufficient'] > int(count*.15):
            raise ValueError('Distribution or abstention cap mismatch')
        totals[split] = count
    report = {'passed': True, 'counts': totals, 'tasks': dict(task_totals), 'source_files': len(parse_cache),
              'cross_split_project_overlap': 0, 'cross_split_canonical_function_overlap': 0,
              'human_reviewed': False, 'scope': 'Syntactic reference labels, not general program semantics or independent human GT.'}
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--verify-only', action='store_true')
    args = parser.parse_args()
    if not args.verify_only:
        if not args.config:
            parser.error('--config required for generation')
        build(json.loads(args.config.read_text()), args.output)
    result = verify(args.output)
    (args.output / 'validation_report.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False, indent=2))
