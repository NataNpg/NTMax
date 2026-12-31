import sys, glob, os

def beautify(src):
    out = []
    ind = 0
    line = []
    i = 0
    n = len(src)
    q = None
    def flush():
        nonlocal line
        s = ''.join(line).strip()
        if s:
            out.append("  " * ind + s)
        line = []
    while i < n:
        c = src[i]
        if q:
            line.append(c)
            if c == '\\' and i + 1 < n:
                line.append(src[i + 1]); i += 2; continue
            if c == q:
                q = None
            i += 1
            continue
        if c in '\'"`':
            q = c; line.append(c); i += 1; continue
        if c == '/' and i + 1 < n and src[i+1] == '/':
            j = src.find('\n', i)
            if j < 0: j = n
            line.append(src[i:j]); i = j; continue
        if c == '/' and i + 1 < n and src[i+1] == '*':
            j = src.find('*/', i + 2)
            j = n if j < 0 else j + 2
            line.append(src[i:j]); i = j; continue
        if c == '/':
            # regex literal heuristic: look back at last significant char
            k = len(line) - 1
            while k >= 0 and line[k] in ' \t': k -= 1
            prev = line[k] if k >= 0 else ''
            if prev in '' or prev in '(,=:[!&|?{};+-*%<>~^':
                j = i + 1
                inclass = False
                while j < n:
                    ch = src[j]
                    if ch == '\\': j += 2; continue
                    if ch == '[': inclass = True
                    elif ch == ']': inclass = False
                    elif ch == '/' and not inclass: break
                    elif ch == '\n': break
                    j += 1
                if j < n and src[j] == '/':
                    j += 1
                    while j < n and src[j].isalpha(): j += 1
                    line.append(src[i:j]); i = j; continue
        if c == '{':
            line.append(c); flush(); ind += 1; i += 1; continue
        if c == '}':
            flush(); ind = max(0, ind - 1); line.append(c)
            # if next is ')' or ',' or ';' keep on same line; else flush
            k = i + 1
            while k < n and src[k] in ' \t': k += 1
            if k < n and src[k] in '),;':
                i += 1; continue
            flush(); i += 1; continue
        if c == ';':
            line.append(c); flush(); i += 1; continue
        if c == '\n':
            line.append(' '); i += 1; continue
        line.append(c); i += 1
    flush()
    return '\n'.join(out)

for f in sys.argv[1:]:
    src = open(f, encoding='utf-8').read()
    base = f[:-3] if f.endswith('.js') else f
    if base.endswith('.pretty'): base = base[:-7]
    open(base + '.pretty.js', 'w', encoding='utf-8').write(beautify(src))
    print('ok', base + '.pretty.js')
