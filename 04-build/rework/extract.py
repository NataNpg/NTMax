import sys, re
path, name = sys.argv[1], sys.argv[2]
lim = int(sys.argv[3]) if len(sys.argv) > 3 else 6000
s = open(path, encoding='utf-8').read()
m = re.search(r'function\s+' + re.escape(name) + r'\s*\(', s)
if not m:
    m = re.search(r'(?:var|const|let)\s+' + re.escape(name) + r'\s*=\s*function', s)
if not m:
    print('NOT FOUND', name); sys.exit(1)
i = s.find('{', m.start())
d = 0; j = i; q = None
while j < len(s):
    c = s[j]
    if q:
        if c == '\\': j += 2; continue
        if c == q: q = None
        j += 1; continue
    if c in '\'"`': q = c; j += 1; continue
    if c == '{': d += 1
    elif c == '}':
        d -= 1
        if d == 0: break
    j += 1
body = s[m.start():j+1]
print(body[:lim])
if len(body) > lim: print('...[TRUNC total %d]' % len(body))
