"""Conservative automatic proxies, not a human/LLM semantic judge.

Expression recall measures quoted reference expressions. Support precision checks
quoted parseable Python expressions against ASTs in the supplied evidence only.
Neither metric validates all natural-language claims or runtime semantics.
"""
import ast
from collections import Counter
import json
import re
import textwrap


def canonical(text):
    text=text.strip()
    if text.startswith('return '):text=text[7:]
    elif text.startswith('raise '):text=text[6:]
    elif text.startswith('if '):text=text[3:].rstrip(':')
    elif text.startswith('elif '):text=text[5:].rstrip(':')
    elif text.startswith('@'):text=text[1:]
    try:
        return ast.dump(ast.parse(text, mode='eval').body,include_attributes=False)
    except (SyntaxError,ValueError,TypeError):
        return None


def code_expressions(text):
    expressions=set()
    for span in re.findall(r'(?<!`)`([^`\n]+)`(?!`)',text):
        if re.search(r'\S+\.py(?::\d+)?$',span):continue
        norm=canonical(span)
        if norm:expressions.add(norm);continue
        try:
            nodes=ast.parse(span).body
            if len(nodes)==1 and isinstance(nodes[0],(ast.Assign,ast.AnnAssign)):
                norm=canonical(ast.unparse(nodes[0].value))
                if norm:expressions.add(norm)
        except (SyntaxError,ValueError,TypeError):pass
    return expressions


def allowed_expressions(record):
    evidence=json.loads(record['messages'][1]['content'].split('\n',1)[1])['evidence']
    allowed=set()
    for source in evidence:
        code=source['text'].split('\n',1)[1]
        if source.get('truncated'):code+='\n    pass'
        try:tree=ast.parse(textwrap.dedent(code))
        except SyntaxError:continue
        for n in ast.walk(tree):
            if isinstance(n,ast.expr):allowed.add(ast.dump(n,include_attributes=False))
            if isinstance(n,ast.arg):allowed.add(canonical(n.arg))
    return allowed


def expected_expressions(record):
    task=record['metadata']['task'];facts=record['metadata']['expected_facts']
    if task=='insufficient':return set()
    if task=='parameters':return {canonical(p['name']) for p in facts}
    if task=='defaults':return {canonical(p['expression']) for p in facts}
    return {canonical(v) for v in facts if v is not None}


def score(record,raw):
    raw=raw.strip();raw=re.sub(r'^```(?:json)?\s*\n([\s\S]*?)\n```$',r'\1',raw)
    answer=None
    try:
        candidate=json.loads(raw)
        if isinstance(candidate,dict) and isinstance(candidate.get('text'),str) and isinstance(candidate.get('sourceIds'),list) and all(isinstance(s,str) for s in candidate['sourceIds']):answer=candidate
    except (ValueError,TypeError):pass
    text=answer['text'] if answer else raw
    evidence=json.loads(record['messages'][1]['content'].split('\n',1)[1])['evidence']
    wanted_ids={e['id'] for e in evidence}
    quoted=code_expressions(text);allowed=allowed_expressions(record);expected=expected_expressions(record)
    task=record['metadata']['task']
    refusal=bool(re.search(r'(?:확인|알|판단|파악|단정|결정|제시|답변)\s*(?:할|수)?\s*(?:수\s*)?(?:없|어렵|불가)|본문[^\n]{0,40}(?:없|제공되지|포함되지)',text))
    result={'json_valid':answer is not None,
            'citation_exact':bool(answer and set(answer['sourceIds'])==wanted_ids),
            'reference_expr_total':len(expected),'reference_expr_found':len(expected & quoted),
            'quoted_expr_total':len(quoted),'quoted_expr_supported':len(quoted & allowed),
            'refusal_detected':refusal,'unanswerable':task=='insufficient',
            'correct_refusal':task=='insufficient' and refusal and not (quoted-allowed),
            'output_bullets_3_to_6':3<=len(text.splitlines())<=6}
    result['all_reference_expr_found']=bool(expected) and expected<=quoted
    return result


def aggregate(rows):
    n=len(rows);totals=Counter()
    for r in rows:totals.update({k:int(v) for k,v in r['scores'].items()})
    ratio=lambda a,b:totals[a]/totals[b] if totals[b] else None
    scored=sum(bool(r['scores']['reference_expr_total']) for r in rows)
    return {'count':n,'json_valid_rate':totals['json_valid']/n if n else None,
            'citation_exact_rate':totals['citation_exact']/n if n else None,
            'quoted_reference_expression_recall':ratio('reference_expr_found','reference_expr_total'),
            'quoted_expression_support_precision':ratio('quoted_expr_supported','quoted_expr_total'),
            'expression_scoring_coverage':sum(bool(r['scores']['quoted_expr_total']) for r in rows)/n if n else None,
            'all_reference_expressions_found_rate':totals['all_reference_expr_found']/scored if scored else None,
            'correct_refusal_rate':ratio('correct_refusal','unanswerable'),
            'unanswerable_count':totals['unanswerable'],
            'bullet_format_rate':totals['output_bullets_3_to_6']/n if n else None,
            'totals':dict(totals)}
