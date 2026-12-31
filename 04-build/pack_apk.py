import sys, zipfile, os
src, dst = sys.argv[1], sys.argv[2]
EXTRA = [
    ('native/dex/classes.dex', 'classes2.dex', zipfile.ZIP_STORED),
    ('../02-rea/apktool-split-x86_64/lib/x86_64/libc++_shared.so', 'lib/x86_64/libc++_shared.so', zipfile.ZIP_STORED),
    ('../02-rea/apktool-split-x86_64/lib/x86_64/libvlc.so', 'lib/x86_64/libvlc.so', zipfile.ZIP_STORED),
    ('../02-rea/apktool-split-x86_64/lib/x86_64/libvlcjni.so', 'lib/x86_64/libvlcjni.so', zipfile.ZIP_STORED),
]
# Bibliotecas oficiais do VLC 3.7.1 (VideoLAN) para TVs ARM
for abi in ('arm64-v8a', 'armeabi-v7a'):
    for lib in ('libc++_shared.so', 'libvlc.so', 'libvlcjni.so'):
        EXTRA.append((f'../02-rea/vlc-oficial-extraido/{abi}/{lib}', f'lib/{abi}/{lib}', zipfile.ZIP_STORED))
zin = zipfile.ZipFile(src)
names = set(zin.namelist())
zout = zipfile.ZipFile(dst, 'w')
for info in zin.infolist():
    zi = zipfile.ZipInfo(info.filename, date_time=info.date_time)
    zi.compress_type = info.compress_type
    zi.external_attr = info.external_attr
    zout.writestr(zi, zin.read(info.filename))
for path, arc, comp in EXTRA:
    assert arc not in names, 'already present: ' + arc
    zi = zipfile.ZipInfo(arc, date_time=(2026, 12, 27, 22, 0, 0))
    zi.compress_type = comp
    zi.external_attr = 0o644 << 16
    zout.writestr(zi, open(path, 'rb').read())
zout.close()
print('packed', dst, os.path.getsize(dst))
for n in ('classes.dex', 'classes2.dex'):
    print(n, 'in zip:', n in zipfile.ZipFile(dst).namelist())
