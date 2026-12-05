"""把歌词行对齐到 whisper 的分段上：字符相似度 + 单调贪心。"""
import difflib
import json
import re
import sys


def strip_marks(s: str) -> str:
    return re.sub(r'\{\{(.+?)\|(\w+)\}\}', r'\1', s)


def load_lines(ts_path: str, quote: str):
    src = open(ts_path, encoding='utf-8').read()
    m = re.search(r'const raw: RawLine\[\] = \[(.*?)\n\]', src, re.S)
    if not m:
        raise SystemExit('no raw array')
    body = m.group(1)
    pat = r"\{\s*raw:\s*'([^']*)'\s*,\s*s:\s*'(\w+)'"
    pat2 = r'\{\s*raw:\s*"([^"]*)"\s*,\s*s:\s*\'(\w+)\''
    items = re.findall(pat, body) or []
    if not items:
        items = re.findall(pat2, body)
    out = []
    for raw, sec in items:
        out.append((strip_marks(raw), sec))
    return out


def main(ts_path, whisper_json, out_json):
    lines = load_lines(ts_path, "'")
    d = json.load(open(whisper_json, encoding='utf-8'))
    segs = []
    for s in d['transcription']:
        txt = s['text'].strip()
        t0 = s['offsets']['from'] / 1000
        t1 = s['offsets']['to'] / 1000
        if not txt:
            continue
        segs.append({'t0': t0, 't1': t1, 'text': txt})

    # 前奏/歌曲信息段是 whisper 的幻觉，直接截掉
    from collections import Counter
    cnt = Counter(s['text'] for s in segs)
    segs = [s for s in segs if not (s['t0'] < 24 and cnt[s['text']] >= 3)]
    segs.sort(key=lambda s: s['t0'])
    print('segments after clean:', len(segs), 'lines:', len(lines))

    def sim(a, b):
        return difflib.SequenceMatcher(None, a, b).ratio()

    if not segs:
        print('no segments')
        return
    result = []
    j = 0
    for i, (text, sec) in enumerate(lines):
        if j >= len(segs):
            j = len(segs) - 1
        best_k, best_s = j, -1.0
        for k in range(j, min(j + 5, len(segs))):
            s = sim(text, segs[k]['text'])
            if s > best_s:
                best_s, best_k = s, k
        result.append({
            'i': i, 't': round(segs[best_k]['t0'], 2),
            'text': text, 'match': segs[best_k]['text'], 'sim': round(best_s, 2)
        })
        j = best_k + 1

    for r in result:
        print(f"{r['i']+1:02d} {r['t']:6.1f} {r['sim']:.2f} {r['text'][:18]:<20} | {r['match'][:18]}")
    json.dump(result, open(out_json, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
