"""Extract structured plan data embedded in the OPM FEHB Plan Comparison Tool results page.

The OPM results page (compare-plans/fehb/Plans?ZipCode=...) embeds every plan it
returns as a JSON literal passed to `new CarriersVM({ Carriers: [...] })`.
This module pulls that literal out and parses it with the json module (no JS eval).

Usage: python -I opm_tool_extract.py <results.html>  -> prints JSON summary
"""
import json
import re
import sys


def extract_carriers(html_text):
    marker = 'new CarriersVM({ Carriers: '
    i = html_text.find(marker)
    if i == -1:
        raise ValueError('CarriersVM data not found in page')
    start = i + len(marker)
    # Walk the JSON array, honoring strings, to find its matching close bracket.
    depth = 0
    in_str = False
    esc = False
    for j in range(start, len(html_text)):
        c = html_text[j]
        if in_str:
            if esc:
                esc = False
            elif c == '\\':
                esc = True
            elif c == '"':
                in_str = False
            continue
        if c == '"':
            in_str = True
        elif c in '[{':
            depth += 1
        elif c in ']}':
            depth -= 1
            if depth == 0:
                return json.loads(html_text[start:j + 1])
    raise ValueError('Unterminated CarriersVM JSON')


def flatten(carriers):
    """Return one dict per plan option shown by the OPM tool."""
    out = []
    for c in carriers:
        for p in c.get('Plans', []):
            out.append({'carrier': c, 'plan': p})
    return out


if __name__ == '__main__':
    with open(sys.argv[1], encoding='utf-8') as f:
        carriers = extract_carriers(f.read())
    rows = flatten(carriers)
    print(json.dumps({'carriers': len(carriers), 'plans': len(rows)}))
