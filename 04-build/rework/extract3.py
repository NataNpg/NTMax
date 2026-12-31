import sys, re
path, start, end = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
lim = int(sys.argv[4]) if len(sys.argv) > 4 else 30000
s = open(path, encoding='utf-8').read().split('\n')[start-1:end]
body = '\n'.join(s)
def short(mo):
    t = mo.group(0)
    if len(t) > 90:
        return t[:70] + '~[' + str(len(t)) + ']'
    return t
out = re.sub(r'"(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\'', short, body)
print(out[:lim])
