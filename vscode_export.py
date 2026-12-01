"""VS Code JSON adapter for this checkout's static engine (no target imports)."""
import argparse
import json
from pathlib import Path
import sys

# Allow isolated-mode execution, without adding the analyzed project to sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ast_parser import scan_repository
from symbol_builder import build_symbol_result
from graph_builder import build_graph
from unresolved_classifier import reclassify_graph
from call_status import annotate_call_statuses
from natural_language_evidence import annotate
from vscode_history import read_history
from vscode_changes import read_changes
from project_intro import project_intro
from architecture_evidence import analyze_architecture, architecture_call_context
from architecture_hierarchy import build_architecture_hierarchy

def export_project(root, days=90, limit=300, *, analysis_profile=None, call_policy=None, progress=None):
    root = Path(root).resolve(strict=True)
    if not root.is_dir():
        raise ValueError('Analysis root must be a directory')
    report = progress or (lambda step, text: None)
    report(0, "소스 파일 읽기·AST 분석")
    facts = scan_repository(root)
    report(1, f"심볼 구성 · {len(facts['files'])}개 파일")
    symbols = build_symbol_result(facts)
    report(2, "호출 관계 계산")
    graph = annotate_call_statuses(reclassify_graph(
        build_graph(symbols, profile=analysis_profile, call_policy=call_policy), symbols), symbols)

    def relative(file):
        return file.removeprefix(root.name + '/')

    files = [relative(f['file']) for f in facts['files']]
    nodes = [{**n, 'name': n.get('canonical_name', n['name']),
              'file': relative(n['file']), 'type': n['kind'].lower(),
              'lineno': n.get('line') or 1} for n in [*graph['nodes'], *graph.get('supplemental_nodes', [])]]
    nodes += [dict(id='file:' + f, name=Path(f).name, file=f, type='file', lineno=1)
              for f in files]
    # Implicit calls (property access, operators, with, sorted key callbacks)
    # are kept apart from call-site edges as calls_implicit.
    edges = [{**e, 'type': e['type'].lower(),
              'lineno': e.get('evidence', {}).get('line')}
             for e in [*graph['edges'], *graph.get('implicit_edges', []), *graph.get('supplemental_edges', [])]]
    edges += [dict(source='file:' + n['file'], target=n['id'], type='contains')
              for n in nodes if n['type'] != 'file']
    report(3, "Git 이력 분석")
    history = read_history(root, set(files), days, limit)
    edges += [dict(source='file:' + p['source'], target='file:' + p['target'],
                   type='cochange', count=len(p['commits']), commits=p['commits'])
              for p in history['pairs']]
    callers = {}
    for edge in edges:
        if edge['type'] in ('calls', 'instantiates'):
            callers.setdefault(edge['target'], set()).add(edge['source'])
    for node in nodes:
        node['callers'] = len(callers.get(node['id'], set()))
        node['changes'] = history['changes'].get(node['file'], 0)

    report(4, "프로젝트 구조 구성")
    architecture_roles = architecture_call_context(
    analyze_architecture(root, files), nodes, edges
    )
    architecture_hierarchy = build_architecture_hierarchy(
    root, files, nodes, edges
)
    report(5, "분석 근거·결과 정리")
    result = dict(source_hashes=annotate(nodes, facts, relative),
                nodes=nodes, edges=edges, history=history,
                architecture_roles=architecture_roles,
                architecture_hierarchy=architecture_hierarchy,
                project=project_intro(root),
                working_changes=read_changes(root, nodes, edges),
                summary=dict(files=len(files), resolved=graph['resolved_call_sites'],
                             unresolved=graph['unresolved_call_sites']),
                status_summary=graph['status_summary'],
                call_statuses=[{**c, 'file': relative(c['file'])}
                               for c in graph['call_statuses']],
                warnings=[f"{relative(e['file'])}: {e['message']}" for e in facts['parse_errors']],
                flow=graph.get('object_flow_stats', {}),
                value_flow=graph.get('value_flow'),
                analysis_profile=graph.get('analysis_profile'), call_graph_policy=graph.get('call_graph_policy'),
                entry_points=graph.get('entry_points', []), reading_order=graph.get('reading_order', {}),
                hierarchy=graph.get('hierarchy', {}), import_cycles=graph.get('import_cycles', []),
                dynamic_calls=graph.get('dynamic_calls', []),
                )
    report(6, "분석 완료 · 결과 전달")
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root')
    parser.add_argument('--days', type=int, default=90)
    parser.add_argument('--limit', type=int, default=300)
    parser.add_argument('--progress', action='store_true', help='Emit stage progress on stderr; stdout remains JSON')
    args = parser.parse_args()
    def report(step, text):
        if args.progress:
            print('KNITCODE_PROGRESS ' + json.dumps(dict(step=step, total=6, text=text)), file=sys.stderr, flush=True)
    print(json.dumps(export_project(args.root, max(1, min(args.days, 3650)),
                                    max(1, min(args.limit, 2000)), progress=report), ensure_ascii=True))
