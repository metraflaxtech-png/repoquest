#!/usr/bin/env python3
"""Build a deterministic, source-free map of a local checkout. No dependencies."""
import argparse
import codecs
import errno
import json
import os
import posixpath
import re
import stat
import subprocess
import sys
import tempfile
import threading
from collections import Counter, defaultdict, deque
from pathlib import Path

MAX_FILES, PER_FILE, MAX_BYTES = 1000, 128 * 1024, 12 * 1024 * 1024
# Only these file types are opened. A name not ending in a known suffix is not
# guessed to be source just because its first few bytes happen to be printable.
LANG = {}
for _lang, _exts in {
    'Python':'py pyi', 'JavaScript':'js jsx mjs cjs', 'TypeScript':'ts tsx mts cts',
    'Go':'go', 'Rust':'rs', 'Java':'java', 'Ruby':'rb', 'PHP':'php', 'C':'c h',
    'C++':'cpp cc cxx hpp hh hxx', 'C#':'cs', 'Shell':'sh bash zsh', 'Kotlin':'kt kts',
    'Swift':'swift', 'Scala':'scala', 'Dart':'dart', 'Lua':'lua', 'Elixir':'ex exs',
    'Haskell':'hs', 'Julia':'jl', 'R':'r', 'Zig':'zig', 'HTML':'html htm',
    'CSS':'css scss less', 'Vue':'vue', 'Svelte':'svelte', 'Markdown':'md markdown',
    'Text':'txt rst adoc', 'YAML':'yml yaml', 'JSON':'json', 'TOML':'toml',
    'XML':'xml', 'SQL':'sql', 'Config':'ini cfg conf properties',
}.items():
    LANG.update({e: _lang for e in _exts.split()})
NAMES = {'makefile':'Make','dockerfile':'Docker','license':'Text','copying':'Text',
         'readme':'Text','changelog':'Text','go.mod':'Config','gemfile':'Ruby',
         'rakefile':'Ruby','cmakelists.txt':'CMake','justfile':'Make'}
SKIP_DIR = set('node_modules vendor vendors target build dist out coverage __pycache__ env venv bower_components site-packages third_party generated'.split())
SKIP_FILES = set('package-lock.json npm-shrinkwrap.json composer.lock cargo.lock yarn.lock pnpm-lock.yaml go.sum poetry.lock uv.lock world.json lore.json repoquest.html'.split())
SECRET = re.compile(r'(?:^|[._-])(?:credentials?|secrets?|passwords?|private[-_]?keys?|service[-_]?account|id_rsa|id_ed25519)(?:[._-]|$)', re.I)
ID = r'[A-Za-z_][A-Za-z_0-9]*'
JS_EXT = ['.js','.jsx','.ts','.tsx','.mjs','.cjs','.mts','.cts','.json']
SYMS = {
    'Python':[(r'^\s*(?:async\s+)?def\s+('+ID+r')\b','function'),(r'^\s*class\s+('+ID+r')\b','class')],
    'JavaScript':[(r'\b(?:function\s*\*?\s*|class\s+)('+ID+r')\b',None)],
    'TypeScript':[(r'\b(function|class|interface|enum)\s+('+ID+r')\b','capture')],
    'Go':[(r'^\s*func\s+(?:\([^)]*\)\s*)?('+ID+r')\b','function'),(r'^\s*type\s+('+ID+r')\b','type')],
    'Rust':[(r'\b(fn|struct|enum|trait|mod)\s+('+ID+r')\b','capture')],
    'Ruby':[(r'^\s*(def|class|module)\s+(?:self\.)?('+ID+r')\b','capture')],
}
for _lang in ('Java','C#','C++','PHP'):
    SYMS[_lang] = [(r'\b(class|interface|enum|struct|trait|function)\s+('+ID+r')\b','capture')]
SYMS['C']=[(r'^\s*(?:(?:static|inline|extern|const)\s+)*(?:void|int|char|long|short|double|float|unsigned|size_t|bool)\s+\**('+ID+r')\s*\(','function')]
KINDS = {'def':'function','fn':'function','mod':'module'}


def lang_for(path):
    """Return the language for an eligible normalised repository-relative path."""
    if not isinstance(path, str) or not path or len(path)>1024 or re.search(r'[\x00-\x1f\x7f\\:\ud800-\udfff]',path):
        return None
    parts = path.split('/')
    if any(not p or p in ('.','..') or len(p)>255 or (p.startswith('.') and p != '.github') for p in parts):
        return None
    if any(p.lower() in SKIP_DIR or SECRET.search(p) for p in parts):
        return None
    base = parts[-1].lower()
    if base in SKIP_FILES or re.search(r'\.(?:min|bundle)\.(?:js|css)$',base):
        return None
    return NAMES.get(base) or LANG.get(base.rsplit('.',1)[1] if '.' in base else '')


# Only filter the reserved artifacts inside a recognizable RepoQuest source tree.
_LAYOUT_MARKERS = {'skills/repoquest/assets/template.html', 'examples/sources.json', 'web/gallery.json'}
_GENERATED_MANIFESTS = {'web/gallery.json', 'media/capture-manifest.json', 'media/legend/sources.json', 'media/star-history.json'}


def _repoquest_layout(paths):
    return _LAYOUT_MARKERS.issubset({p for p in paths if p in _LAYOUT_MARKERS})


def _generated_output(path):
    return path in _GENERATED_MANIFESTS or bool(re.fullmatch(r'web/worlds/[a-z0-9]+(?:-[a-z0-9]+)*/index[.]html', path))


HASH = frozenset('Python Ruby PHP Shell YAML TOML Make Docker Config R Julia Elixir'.split())
SLASH = frozenset('JavaScript TypeScript Go Rust Java PHP C C++ C# Kotlin Swift Scala Dart Zig JSON Vue Svelte'.split())
DASH = frozenset('SQL Lua Haskell'.split())


def lex(text, lang):
    """Mask comments for imports and quoted text for declarations. Never evaluate source."""
    hash_line = lang in HASH
    slash = lang in SLASH
    block_slash = slash or lang == 'CSS'
    dash = lang in DASH
    html = lang in ('HTML','XML','Markdown','Vue','Svelte')
    quotes = "'\"" + ('`' if lang in ('JavaScript','TypeScript','Go','Ruby','Shell') else '')
    comments, clean, mask = [], [], []
    # Line-based to avoid treating text inside a multiline literal as syntax.
    state = end = ''
    depth = 0
    for line in text.split('\n'):
        i = 0
        out, bare = [], []
        while i<len(line):
            c = line[i]
            if state == 'comment':
                if lang == 'Rust':
                    j = i
                    while j < len(line) and depth:
                        if line.startswith('/*',j): depth += 1; j += 2
                        elif line.startswith('*/',j): depth -= 1; j += 2
                        else: j += 1
                else:
                    j = line.find(end,i)
                    j = len(line) if j<0 else j+len(end)
                comments.append(line[i:j]); out.append(' '*(j-i)); bare.append(' '*(j-i))
                if (lang == 'Rust' and not depth) or (lang != 'Rust' and line[i:j].endswith(end)): state = ''
                i = j
            elif state in ('quote','raw'):
                j = i
                while j<len(line):
                    if line.startswith(end,j):
                        j += len(end); state=''; break
                    j += 2 if state == 'quote' and line[j]=='\\' else 1
                # Collapse continuations so a quoted pseudo-import stays inert.
                out.append(' '*(j-i)); bare.append(' '*(j-i)); i = j
            elif (hash_line and c=='#') or (slash and line.startswith('//',i)) or (dash and line.startswith('--',i)):
                comments.append(line[i:]); break
            elif (block_slash and line.startswith('/*',i)) or (html and line.startswith('<!--',i)):
                end = '-->' if line.startswith('<!--',i) else '*/'
                state='comment'; depth=1; i+=4 if end=='-->' else 2
                out.append(' '*len(end if end=='*/' else '<!--')); bare.append(' '*len(end if end=='*/' else '<!--'))
            elif c in quotes:
                raw = (re.search(r'(?<![A-Za-z0-9_])(?:[bc]?r)(#{0,255})$',line[max(0,i-259):i])
                       if lang == 'Rust' and c == '"' else None)
                end = '"' + raw[1] if raw else c*3 if lang=='Python' and line.startswith(c*3,i) else c
                j = i+(1 if raw else len(end))
                while j<len(line) and not line.startswith(end,j):
                    j += 2 if not raw and line[j]=='\\' else 1
                if j<len(line):
                    j+=len(end); out.append(line[i:j] if len(end)==1 else ' '*(j-i))
                else:
                    j=len(line); out.append(' '*(j-i))
                    if raw: state='raw'
                    elif len(end)==3 or c=='`' or (lang=='Rust' and c=='"') or lang in ('Ruby','JavaScript','TypeScript','Go') and line.endswith('\\'):
                        state='quote'
                bare.append(' '*(j-i)); i=j
            else:
                j=i+1
                while j<len(line) and line[j] not in "'\"`/#-<":
                    j+=1
                out.append(line[i:j]); bare.append(line[i:j]); i=j
        cleaned=''.join(out)
        if cleaned.strip(): clean.append(cleaned); mask.append(''.join(bare))
    todos = sum(len(re.findall(r'\b(?:TODO|FIXME)\b', c, re.ASCII)) for c in comments)
    return clean, mask, todos


def symbols(lines, lang):
    result, seen = [], set()
    for line in lines:
        for pat, kind in SYMS.get(lang,[]):
            m = re.search(pat,line,re.ASCII)
            if not m: continue
            if kind == 'capture': k,n=m.groups(); k=KINDS.get(k,k)
            elif kind is None: n=m[1]; k='class' if m[0].startswith('class') else 'function'
            else: n,k=m[1],kind
            if (k,n) not in seen:
                seen.add((k,n)); result.append({'name':n,'kind':k})
                if len(result)==32: return result
    return result


# A deliberately small field note, not a comment index. Inspect only the start
# of the file. Discard questionable prose whole rather than saving a fragment.
def header_summary(source, lang):
    prefix = source[:3072]
    if len(prefix) < len(source): prefix = prefix[:prefix.rfind('\n') + 1]
    lines = prefix.split('\n')[:24]
    while lines and (not lines[0].strip(' \t') or lines[0].startswith('#!')
                     or lang == 'Python' and re.match(r'^#.*coding[:=]', lines[0])):
        lines.pop(0)
    if not lines: return None
    def paragraph(body):
        parts = [s.strip(' \t') for s in body.strip(' \t\n').split('\n')]
        if len(parts) >= 3 and re.fullmatch(r'[~=-]{3,}', parts[1]):
            parts = parts[2:]
            while parts and not parts[0]: parts.pop(0)
        selected = []
        for part in parts[:4]:
            if not part: break
            selected.append(part)
            if re.search(r'[.!?](?: +|$)', part): break
        # Don't cut a long wrapped paragraph mid-sentence.
        if len(parts) > len(selected) and parts[len(selected)] and selected and not re.search(r'[.!?](?: +|$)', selected[-1]): return ''
        return ' '.join(selected)
    def comment_paragraph(pattern):
        body = []
        for line in lines:
            m = re.match(pattern,line)
            if not m: break
            body.append(line[m.end():])
        return paragraph('\n'.join(body))
    row = lines[0]
    if lang == 'Python':
        # Comments can precede a real module docstring. Don't look past code,
        # or mistake a docstring on the first function for one on the module.
        i = 0
        while i < len(lines) and (not lines[i].strip(' \t') or lines[i].startswith('#')): i += 1
        first = lines[i] if i < len(lines) else ''
        quote = re.match(r"""^(?:[uUrR])?('{3}|"{3})""", first)
        if quote:
            tail = '\n'.join([first[quote.end():], *lines[i + 1:]])
            # The first delimiter can only close a stand-alone literal.
            end = tail.find(quote[1])
            if end < 0 or tail[end + 3:].split('\n', 1)[0].strip(' \t'): return None
            content = tail[:end].lstrip(' \t\n')
            row = paragraph(content)
        elif row.startswith('#'): row = comment_paragraph(r'^#')
        else: return None
    elif lang == 'Markdown' and re.match(r'^#{1,6} ', row):
        row = re.sub(r'^#{1,6} +', '', row)
    elif row.startswith('/*') and lang in SLASH | {'CSS'}:
        block = '\n'.join(lines)[2:]
        end = block.find('*/')
        if end < 0: return None
        body = re.sub(r'^[ \t*]+', '', block[:end], flags=re.M).strip(' \t\n')
        row = paragraph(body.lstrip('!'))
    elif row.startswith('//') and lang in SLASH: row = comment_paragraph(r'^//[!/]?')
    elif row.startswith('#') and lang in HASH: row = comment_paragraph(r'^#')
    elif row.startswith('--') and lang in DASH: row = comment_paragraph(r'^--')
    else: return None
    row = re.sub(r'`([A-Za-z][A-Za-z0-9_-]{0,30})`', r'\1', row)
    row = re.sub(r'[ \t]+', ' ', row).strip(' ')
    if (not 4 <= len(row) <= 240 or not row[0].isalpha()
            or any(not (c.isalpha() or c.isdecimal() or c in " _.,!?()'’–—-") for c in row)): return None
    if re.search(r'(?:copyright|licen[sc]e|SPDX|all rights reserved|generated|@|credential|passwd|password|passphrase|secret|private|confidential|bearer|token|api[-_ ]?key|access[-_ ]?key|(?:access|activation|verification|recovery|security|device|unlock)[-_ ]?code|client[-_ ]?(?:id|identifier)|internal use|todo|fixme|gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|AKIA[A-Z0-9]{12}|ASIA[A-Z0-9]{12})|[A-Za-z0-9_-]{25,}|\d{4,}|\.[A-Za-z]{2,}(?![A-Za-z])', row, re.I|re.ASCII): return None
    sentence = re.split(r'(?<=[.!?]) +', row, maxsplit=1)[0]
    if len(sentence) > 144 or len(sentence.split(' ')) < 2: return None
    return sentence


def explicit_exports(clean, masks, lang):
    """Common explicit forms only. A detected declaration isn't an export."""
    found = []
    def add(name):
        if len(name) <= 80 and name not in found and len(found) < 16: found.append(name)
    all_uses = [line for line in masks if re.search(r'\b__all__\b', line, re.ASCII)] if lang == 'Python' else []
    # CommonJS aliases may be shadowed, rebound or replaced. Only claim
    # names when references to the corresponding binding are simple
    # property assignments. ESM declarations are independent.
    refs = [re.sub(r'\bexports\s*\.\s*'+ID+r'\s*=(?!=|>)', '',
                   re.sub(r'\bmodule\s*\.\s*exports\s*\.\s*'+ID+r'\s*=(?!=|>)', '', line, flags=re.ASCII),
                   flags=re.ASCII) for line in masks] if lang in ('JavaScript','TypeScript') else []
    module_safe = not any(re.search(r'\bmodule\b', line, re.ASCII) for line in refs)
    exports_safe = module_safe and not any(re.search(r'\bexports\b', line, re.ASCII) for line in refs)
    depth = []
    for line, bare in zip(clean, masks):
        if lang in ('JavaScript','TypeScript','Rust','Go'):
            top = not depth
            for ch in bare:
                if ch in '({[': depth.append(ch)
                elif ch in ')}]':
                    if not depth or '({['[')}]'.index(ch)] != depth.pop(): return found
            if not top: continue
        if lang in ('JavaScript','TypeScript'):
            m = re.match(r'^[ \t]*export[ \t]+(?:declare[ \t]+)?(?:async[ \t]+)?(?:const|let|var|function|class|interface|enum|type)[ \t]+('+ID+r')(?=[ \t({:;=<\[]|$)', bare, re.ASCII)
            if m: add(m[1])
            elif re.match(r'^[ \t]*export[ \t]+default\b', bare, re.ASCII): add('default')
            else:
                names = re.match(r'^[ \t]*export[ \t]*(?:type[ \t]+)?\{([^}]{1,512})\}', bare)
                if names:
                    for part in names[1].split(','):
                        m = re.fullmatch(r'[ \t]*(?:type[ \t]+)?('+ID+r')(?:[ \t]+as[ \t]+('+ID+r'))?[ \t]*', part)
                        if m: add(m[2] or m[1])
                else:
                    m = re.match(r'^[ \t]*(module\.)?exports\.('+ID+r')[ \t]*=(?!=|>)', bare)
                    if m and (module_safe if m[1] else exports_safe): add(m[2])
        elif lang == 'Python' and len(all_uses) == 1 and re.match(r'^__all__[ \t]*=', bare):
            m = re.fullmatch(r"""__all__[ \t]*=[ \t]*(?:\[([^\[\]]{0,512})\]|\(([^()]{0,512})\))[ \t]*""", line)
            if m and (m[1] is not None or ',' in m[2]):
                parts = (m[1] if m[1] is not None else m[2]).strip(' \t').removesuffix(',').split(',')
                names = [re.fullmatch(r"""[ \t]*(["'])("""+ID+r""")\1[ \t]*""", part) for part in parts]
                if all(names):
                    for n in names: add(n[2])
        elif lang == 'Python' and not all_uses:
            m = re.match(r'^from[ \t]+[.\w]+[ \t]+import[ \t]+('+ID+r')[ \t]+as[ \t]+\1[ \t]*$', bare, re.ASCII)
            if m: add(m[1])
        elif lang == 'Rust':
            m = re.match(r'^pub[ \t]+(?:async[ \t]+)?(?:fn|struct|enum|trait|mod|type|const|static)[ \t]+('+ID+r')(?=[ \t({:;=<\[]|$)', bare, re.ASCII)
            if m: add(m[1])
        elif lang == 'Go':
            m = re.match(r'^(?:func|type|const|var)[ \t]+([A-Z][A-Za-z_0-9]*)(?=[ \t({:;=<\[]|$)', bare, re.ASCII)
            if m: add(m[1])
        if len(found) == 16: break
    return found


def join(*parts):
    return posixpath.normpath(posixpath.join(*parts))


def _resolved_imports(p, lang, lines, masks, paths, dirs, packages, modules, go_defs=None):
    """Resolve local paths without ever reading another file."""
    d=posixpath.dirname(p)
    hits=set()
    def choose(candidates):
        for candidate in candidates:
            if candidate in paths:
                hits.add(candidate); return True
        return False
    def py(base, module):
        stem=join(base,module.replace('.','/')) if module else (base or '.')
        return choose([stem+'.py',stem+'.pyi',join(stem,'__init__.py'),join(stem,'__init__.pyi')])
    seen_go_dirs=set(); go_block=False; go_aliases={}
    for ln,bare in zip(lines,masks):
        def code_matches(pattern):
            return (m for m in re.finditer(pattern,ln,re.ASCII) if bare[m.start():m.start()+1].strip())
        if lang=='Python':
            m=re.match(r'^\s*from\s+([.\w]+)\s+import\s+(.+)',ln,re.ASCII)
            if m:
                mod,names=m.groups(); level=len(mod)-len(mod.lstrip('.'))
                base=join(d,*(['..']*max(0,level-1))) if level else ''
                mod=mod[level:]
                for part in names.strip('() ').split(','):
                    v=re.match(ID,part.strip())
                    sub=(mod+'.' if mod else '')+(v[0] if v else '')
                    if not v or not py(base,sub) and not (not level and py('src',sub)):
                        if not py(base,mod) and not level: py('src',mod)
            else:
                m=re.match(r'^\s*import\s+(.+)',ln)
                if m:
                    for part in m[1].split(','):
                        v=re.match(r'[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*',part.strip(),re.ASCII)
                        if v and not py('',v[0]): py('src',v[0])
        elif lang in ('JavaScript','TypeScript'):
            for m in code_matches(r'''(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)["'](\.{1,2}(?:/[^"'\r\n]*)?)["']'''):
                base=join(d,m[1]); cs=[base]+[base+e for e in JS_EXT]+[join(base,'index'+e) for e in JS_EXT]
                if base.endswith('.js'): cs += [base[:-3]+e for e in ('.ts','.tsx')]
                choose(cs)
        elif lang=='Go':
            if re.match(r'^\s*import\s*\(',ln): go_block=True
            is_import=go_block or re.match(r'^\s*import\s',ln)
            if is_import:
                for match in re.finditer(r'["`]([^"`]+)["`]',ln):
                    ref=match[1]
                    for md,mod in modules.items():
                        if ref==mod or ref.startswith(mod+'/'):
                            dest=join(md,ref[len(mod):].lstrip('/'))
                            dest='' if dest=='.' else dest
                            if go_defs is not None:
                                decl=go_defs.get(dest)
                                if not decl or len(decl[0])!=1: continue
                                prefix=re.sub(r'^import(?:\s+|$)','',ln[:match.start()].strip()).strip()
                                alias=prefix or next(iter(decl[0]))
                                if alias!='_' and re.fullmatch(r'[A-Za-z_]\w*',alias,re.ASCII): go_aliases[alias]=decl[1]
                            elif dest not in seen_go_dirs:
                                # Nominate candidates only; final roads require a selector.
                                seen_go_dirs.add(dest)
                                hits.update(q for q in dirs.get(dest,()) if q.endswith('.go') and not q.endswith('_test.go') and q!=p)
            if go_block and ')' in ln: go_block=False
        elif lang=='Rust':
            m=re.search(r'\bmod\s+('+ID+r')\s*;',bare)
            if m:
                stem=posixpath.basename(p)[:-3]; parent=d if stem in ('main','lib','mod') else join(d,stem)
                base=join(parent,m[1]); choose([base+'.rs',join(base,'mod.rs')])
            m=re.search(r'\buse\s+(crate|self|super)::([A-Za-z_]\w*(?:::[A-Za-z_]\w*)*)',bare,re.ASCII)
            if m:
                if m[1]=='crate':
                    a=p.split('/')[:-1]; base='/'.join(a[:len(a)-a[::-1].index('src')]) if 'src' in a else ''
                else:
                    stem=posixpath.basename(p)[:-3]; base=d if stem in ('main','lib','mod') else join(d,stem)
                    if m[1]=='super': base=posixpath.dirname(base)
                pieces=m[2].split('::')
                while pieces:
                    t=join(base,*pieces)
                    if choose([t+'.rs',join(t,'mod.rs')]): break
                    pieces.pop()
        elif lang in ('Java','C#','PHP'):
            pat={'Java':r'\bimport\s+(?:static\s+)?([\w.*]+)\s*;', 'C#':r'\busing\s+(?:static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;', 'PHP':r'\buse\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;'}[lang]
            for m in code_matches(pat):
                name=m[1].rstrip('.*').strip('\\')
                found=packages.get((lang,name),())
                if not found and lang=='Java' and 'static ' in m[0]: found=packages.get((lang,name.rpartition('.')[0]),())
                hits.update(x for x in found if x!=p)
            if lang=='PHP':
                for m in code_matches(r'''\b(?:require|include)(?:_once)?\s*\(?\s*(?:(__DIR__)\s*\.\s*)?["']([^"']+)["']'''):
                    ref=m[2].lstrip('/') if m[1] else m[2]; choose([join(d,ref),ref])
        elif lang=='Ruby':
            for m in code_matches(r'''\brequire(_relative)?\s*\(?\s*["']([^"']+)["']'''):
                roots=[d] if m[1] else ['lib','']
                choose([x for root in roots for x in (join(root,m[2]),join(root,m[2])+'.rb')])
        elif lang in ('C','C++'):
            m=re.match(r'^\s*#\s*include\s*"([^"]+)"',ln)
            if m: choose([join(d,m[1]),m[1],join('include',m[1])])
            else:
                named=re.match(r'^\s*#\s*include\s*<([A-Za-z_][\w.-]*(?:/[\w.-]+)+)>',ln,re.ASCII)
                if named and not any(s in ('.','..') for s in named[1].split('/')):
                    choose(['include/'+named[1]])
    if go_aliases:
        for bare in masks:
            for m in re.finditer(r'\b([A-Za-z_]\w*)\s*\.\s*([A-Z]\w*)',bare,re.ASCII):
                defs=go_aliases.get(m[1],{}).get(m[2],())
                if len(defs)==1: hits.update(q for q in defs if q!=p)
    return hits


def dependency_graph(rows, lines, masks):
    paths = {r['path'] for r in rows}
    langs = {r['path']: r['language'] for r in rows}
    declarations = {r['path']:r['symbols'] for r in rows}
    dirs = defaultdict(list)
    packages, modules = defaultdict(list), {}
    go_defs=defaultdict(lambda:(set(),defaultdict(set)))
    for p in sorted(paths):
        d=posixpath.dirname(p); dirs[d].append(p)
        lang=langs[p]
        if p.rpartition('/')[2]=='go.mod':
            for ln in lines[p]:
                m=re.match(r'^\s*module\s+["\']?([^\s"\']+)', ln)
                if m: modules[d]=m[1]; break
        if lang=='Go' and not p.endswith('_test.go'):
            names,decl=go_defs[d]
            for ln in masks[p]:
                if m:=re.match(r'^package\s+(\w+)',ln,re.ASCII): names.add(m[1])
                if m:=re.match(r'^(?:type|func|var|const)\s+([A-Z]\w*)\b',ln,re.ASCII): decl[m[1]].add(p)
        if lang in ('Java','C#','PHP'):
            marker='package' if lang=='Java' else 'namespace'
            sep='\\' if lang=='PHP' else '.'
            ns=''
            for ln in masks[p]:
                m=re.search(r'\b'+marker+r'\s+([\w.\\]+)', ln,re.ASCII)
                if m: ns=m[1].strip(sep); break
            for s in declarations[p]:
                if s['kind'] in ('class','interface','enum','struct','trait'):
                    packages[(lang,ns)].append(p)
                    packages[(lang,ns+sep+s['name'] if ns else s['name'])].append(p)
    graph={}; limited=False; edge_budget=2_000_000
    widths={p:len(p.encode('utf-8')) for p in paths}
    # rows are already in path order. Integer sort keys avoid repeatedly
    # comparing long shared directory prefixes in dense namespace imports.
    rank={r['path']:i for i,r in enumerate(rows)}
    min_width=min(widths.values(),default=0)
    for row in rows:
        p,lang=row['path'],row['language']
        hits=_resolved_imports(p,lang,lines[p],masks[p],paths,dirs,packages,modules,go_defs)
        edges=[]
        if widths[p]+min_width+32<=edge_budget:
            for q in sorted(hits,key=rank.__getitem__):
                if len(edges)>=64: break
                weight=widths[p]+widths[q]+32
                if weight<=edge_budget:
                    edges.append(q); edge_budget-=weight
        if len(edges)<len(hits): limited=True
        graph[p]=edges
    return graph,limited


_SOURCE_ROOTS = set('src source lib app cmd pkg crates packages compiler library internal include'.split())
_SAMPLE_FOLDERS = set('doc docs documentation example examples sample samples demo demos tutorial tutorials'.split())
_TEST_FOLDERS = set('test tests spec specs __tests__ fixtures __fixtures__ benchmarks benches'.split())
_PROJECT_FILES = set('Markdown Text YAML JSON TOML XML Config Make Docker CMake'.split())
_AUXILIARY_FOLDERS = set('typings vscode-dts generated __generated__ codegen'.split())
_ENTRY_STEMS = set('main __main__ index __init__ lib mod cli app'.split())


def _priority(path, lang, name):
    parts=path.lower().split('/')
    file=parts.pop(); root=parts[0] if parts else '.'
    stem=re.sub(r'\.[^.]+$', '', file)
    group='/'.join(parts[:2]) if root in ('crates','packages') and len(parts)>1 else root
    if parts[:2]==['src','vs'] and len(parts)>2 and parts[2] in ('base','platform','editor','workbench'):
        group='/'.join(parts[:3])
    entry=stem in _ENTRY_STEMS or stem==name or file=='go.mod'
    if re.search(r'\.d\.(?:ts|mts|cts)$|\.pyi$|[.-](?:gen|generated)\.[^.]+$',file) or any(p in _AUXILIARY_FOLDERS for p in parts): tier=5
    elif any(p in _SAMPLE_FOLDERS for p in parts) or lang in ('Markdown','Text'): tier=4
    elif any(p in _TEST_FOLDERS for p in parts) or re.search(r'(?:^test[_-]|(?:[._-](?:spec|test))$)',stem): tier=2
    elif file=='go.mod': tier=0
    elif lang in _PROJECT_FILES: tier=3
    elif root in _SOURCE_ROOTS or root==name or any(parts[i:i+3]==['src','main','java'] for i in range(len(parts))) or (not parts and (entry or lang=='Go')): tier=0
    else: tier=1
    return tier,group,not entry,len(parts)


class _ReadPlan:
    """Seed source districts, follow observed local imports, then fill by role."""
    def __init__(self, entries, name, sampling):
        self.tree={p for p,_,_ in entries}; self.left=set(self.tree); self.seeds=deque(); self.promoted=set()
        self.targets=deque(); self.ordered=deque(); self.sampling=sampling
        self.seed_candidate=None; self.seed_accepted=False
        self.eligible_targets=set(); self.dirs=defaultdict(list); self.modules={}; self.hints=defaultdict(list)
        if not sampling:
            self.ordered.extend(sorted(self.left)); return
        groups=[defaultdict(list) for _ in range(6)]
        key=str(name).strip().lower()
        for p,_,lang in entries:
            tier,group,not_entry,depth=_priority(p,lang,key)
            if tier<=1: self.eligible_targets.add(p)
            groups[tier][group].append((not_entry,depth,p))
            # Maven class paths are nominations only; edges use declarations.
            java=re.search(r'(?:^|/)src/main/java/(.+)\.java$',p)
            if java: self.hints[('Java',java[1].replace('/','.'))].append(p)
            if p.endswith('.go'): self.dirs[posixpath.dirname(p)].append(p)
        for tier,g in enumerate(groups):
            buckets=[deque(p for _,_,p in sorted(g[k])) for k in sorted(g)]
            if tier==0: self.seeds.extend(deque(b) for b in buckets)
            active=buckets
            while active:
                more=[]
                for b in active:
                    self.ordered.append(b.popleft())
                    if b: more.append(b)
                active=more

    def __iter__(self):
        while self.left:
            if self.seeds:
                bucket=self.seeds.popleft(); p=bucket.popleft()
                self.seed_candidate=p; self.seed_accepted=False
                if p in self.left:
                    self.left.remove(p); yield p
                # A rejected seed (size, access or non-text) leaves its district
                # unresolved. Retry round-robin before following import trails.
                if not self.seed_accepted and bucket: self.seeds.append(bucket)
                self.seed_candidate=None
                continue
            p=(self.targets or self.ordered).popleft()
            if p in self.left:
                self.left.remove(p); yield p

    def observe(self,p,lang,lines,masks):
        if p==self.seed_candidate: self.seed_accepted=True
        if not self.sampling or not self.left: return
        if p.rpartition('/')[2]=='go.mod':
            for line in lines:
                m=re.match(r'^\s*module\s+["\']?([^\s"\']+)',line)
                if m: self.modules[posixpath.dirname(p)]=m[1]; break
        hits=_resolved_imports(p,lang,lines,masks,self.tree,self.dirs,self.hints,self.modules)
        for target in sorted(hits):
            if target in self.left and target in self.eligible_targets and target not in self.promoted:
                self.promoted.add(target); self.targets.append(target)


def components(graph, reverse):
    """Iterative Kosaraju traversal, including graphs deeper than Python's stack."""
    seen, order = set(), []
    for p in graph:
        if p in seen: continue
        seen.add(p); stack=[(p,iter(graph[p]))]
        while stack:
            v, neighbours=stack[-1]
            w=next(neighbours,None)
            if w is None: order.append(v); stack.pop()
            elif w not in seen: seen.add(w); stack.append((w,iter(graph[w])))
    seen.clear(); cycles=[]
    for p in reversed(order):
        if p in seen: continue
        members=[]; todo=[p]; seen.add(p)
        while todo:
            v=todo.pop(); members.append(v)
            for w in reverse[v]:
                if w not in seen: todo.append(w); seen.add(w)
        if len(members)>1 or p in graph[p]: cycles.append(sorted(members))
    return sorted(cycles)


def safe_name(name):
    name=str(name).strip()
    if not name or len(name)>200 or re.search(r'[\x00-\x1f\x7f/@\\:\ud800-\udfff]',name): return 'repository'
    return name


def _assemble(entries, read, name, commit, max_files, per_file, max_bytes):
    for n,hard in ((max_files,MAX_FILES),(per_file,PER_FILE),(max_bytes,MAX_BYTES)):
        if not isinstance(n,int) or not 0 <= n <= hard: raise ValueError('scan limit exceeds supported bounds')
    if commit is not None and not re.fullmatch('[0-9a-fA-F]{7,64}',commit): raise ValueError('invalid commit ID')
    if _repoquest_layout(p for p,_,_ in entries):
        entries=[e for e in entries if not _generated_output(e[0])]
    by_path={p:(size,lang) for p,size,lang in entries}
    sampling=len(entries)>max_files or sum(min(size,per_file) for p,size,lang in entries if size<=per_file or lang not in _PROJECT_FILES)>max_bytes
    plan=_ReadPlan(entries,name,sampling)
    rows,lines,masks=[],{},{}
    used=0; skipped=False; inaccessible=False
    for p in plan:
        size,lang=by_path[p]
        want=min(size,per_file); partial=want<size
        if len(rows)>=max_files or (partial and (lang in _PROJECT_FILES or not want)) or want>max_bytes-used:
            skipped=True; continue
        # Reserve the physical byte size even if a read fails or cannot be decoded.
        used+=want
        raw=read(p,size,want)
        if raw is None: inaccessible=True; continue
        if len(raw)!=want: inaccessible=True; continue
        if b'\x00' in raw: continue
        try:
            if partial:
                codecs.getincrementaldecoder('utf-8')(errors='strict').decode(raw,final=False)
                raw=raw[:1+max(raw.rfind(b'\n'),raw.rfind(b'\r'))]
            source=raw.decode('utf-8-sig').replace('\r\n','\n').replace('\r','\n')
        except UnicodeDecodeError: continue
        cleaned,bare,todos=lex(source,lang); lines[p]=cleaned; masks[p]=bare
        plan.observe(p,lang,cleaned,bare)
        rows.append({'path':p,'language':lang,'bytes':size,
                     'lines':source.count('\n')+int(bool(source) and not source.endswith('\n')),
                     'imports':[], 'imported_by':[], 'todos':todos,'symbols':symbols(bare,lang)})
        if partial: rows[-1]['scanned_bytes']=len(raw)
        summary=header_summary(source,lang)
        if summary: rows[-1]['summary']=summary
        names=explicit_exports(cleaned,bare,lang)
        if names: rows[-1]['exports']=names
    rows.sort(key=lambda r:r['path'])
    graph,edge_limit=dependency_graph(rows,lines,masks); incoming={p:[] for p in graph}; groups=defaultdict(list)
    for p,edges in graph.items():
        for q in edges: incoming[q].append(p)
    for row in rows:
        p=row['path']; row['imports']=graph[p]; row['imported_by']=incoming[p]
        groups[p.split('/',1)[0] if '/' in p else '.'].append(p)
    warnings=[]
    if skipped: warnings.append('Scan limits omitted eligible files.')
    if inaccessible: warnings.append('Some eligible files changed or could not be read.')
    if any('scanned_bytes' in r for r in rows): warnings.append('Large source files show facts from a bounded prefix.')
    if edge_limit: warnings.append('Dependency link limits omitted edges; cycles may be incomplete.')
    return {'schema_version':1,'repo':{'name':safe_name(name),'commit':commit,'total_files':len(entries),
            'scanned_files':len(rows),'truncated':skipped or inaccessible},'files':rows,
            'regions':[{'name':n,'paths':groups[n]} for n in sorted(groups)],
            'cycles':components(graph,incoming),'history':None,'warnings':warnings}


def scan_files(records, name='repository', commit=None, max_files=MAX_FILES, per_file=PER_FILE, max_bytes=MAX_BYTES):
    """Scan a mapping of normalised relative paths to bytes; never perform I/O."""
    entries=[(p,len(b),lang) for p,b in records.items() if (lang:=lang_for(p))]
    return _assemble(entries,lambda p,size,want:records[p][:want],name,commit,max_files,per_file,max_bytes)


def _entries(root, exclude, allow=None):
    entries=[]; inaccessible=False; nested=False
    # When Git supplied an allowlist, do not enumerate ignored directories.
    prefixes=None
    if allow is not None:
        prefixes=set()
        for path in allow:
            d=posixpath.dirname(path)
            while d and d not in prefixes:
                prefixes.add(d); d=posixpath.dirname(d)
    def directory(p):
        nonlocal nested, inaccessible
        if p in exclude or (prefixes is not None and p not in prefixes) or not lang_for(p+'/file.txt'):
            return False
        # A nested checkout may have different ignore rules or redirected
        # metadata. Never descend by treating it as an ordinary directory.
        sub=root/p
        if sub.is_symlink(): return False
        try:
            (sub/'.git').lstat()
        except FileNotFoundError:
            return True
        except OSError:
            inaccessible=True
            return False
        nested=True
        return False
    def entry(p,info):
        if p not in exclude and (allow is None or p in allow) and stat.S_ISREG(info.st_mode):
            lang=lang_for(p)
            if lang: entries.append((p,info.st_size,lang))
    def error(exc):
        nonlocal inaccessible
        inaccessible=True
    if hasattr(os,'fwalk'):
        # fwalk pins each directory descriptor and rejects symlink swaps.
        for folder,dirs,files,fd in os.fwalk(root,topdown=True,onerror=error,follow_symlinks=False):
            rel=Path(folder).relative_to(root).as_posix()
            pre='' if rel=='.' else rel+'/'
            dirs[:]=[d for d in dirs if directory(pre+d)]
            for f in files:
                p=pre+f
                if p in exclude or not lang_for(p) or (allow is not None and p not in allow): continue
                try: entry(p,os.stat(f,dir_fd=fd,follow_symlinks=False))
                except OSError as exc: error(exc)
    else:
        for folder,dirs,files in os.walk(root,topdown=True,onerror=error,followlinks=False):
            rel=Path(folder).relative_to(root).as_posix()
            pre='' if rel=='.' else rel+'/'
            dirs[:]=[d for d in dirs if directory(pre+d) and not (Path(folder)/d).is_symlink()]
            for f in files:
                p=pre+f
                if p in exclude or not lang_for(p) or (allow is not None and p not in allow): continue
                try: entry(p,(Path(folder)/f).lstat())
                except OSError as exc: error(exc)
    return entries,inaccessible,nested


def _read_bounded(root, path, size, want):
    # openat + O_NOFOLLOW pins each directory and the final file where available.
    fd=None; directory=None
    try:
        if os.open in os.supports_dir_fd and hasattr(os,'O_NOFOLLOW') and hasattr(os,'O_DIRECTORY'):
            flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW
            directory=os.open(root,flags)
            parts=path.split('/')
            for part in parts[:-1]:
                child=os.open(part,flags,dir_fd=directory); os.close(directory); directory=child
            fd=os.open(parts[-1],os.O_RDONLY|os.O_NOFOLLOW|getattr(os,'O_NONBLOCK',0),dir_fd=directory)
        else:
            full=root.joinpath(*path.split('/'))
            if full.resolve(strict=True)!=full: return None
            fd=os.open(full,os.O_RDONLY|getattr(os,'O_BINARY',0)|getattr(os,'O_NONBLOCK',0))
        info=os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size!=size: return None
        with os.fdopen(fd,'rb') as stream:
            fd=None
            raw=stream.read(want)
            after=os.fstat(stream.fileno())
            if after.st_size!=size or after.st_mtime_ns!=info.st_mtime_ns: return None
            return raw
    except (OSError,RuntimeError): return None
    finally:
        if fd is not None: os.close(fd)
        if directory is not None: os.close(directory)


def _git(root,args,cap):
    """Bound subprocess output, elapsed time and available Git transports."""
    env={k:v for k,v in os.environ.items() if not k.startswith('GIT_')}
    env.update({'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':os.devnull,'GIT_TERMINAL_PROMPT':'0',
                'GIT_ALLOW_PROTOCOL':'','GIT_NO_LAZY_FETCH':'1','GIT_OPTIONAL_LOCKS':'0','LC_ALL':'C'})
    try:
        proc=subprocess.Popen(['git','--no-pager','--no-replace-objects','--literal-pathspecs','-c','core.fsmonitor=false',
                    '-c','core.hooksPath='+os.devnull,'-c','core.excludesFile='+os.devnull,'-c','log.showSignature=false',
                    '--git-dir='+str(root/'.git'),'--work-tree='+str(root),*args],
                    cwd=root,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    except OSError: return None
    result=[]
    def read():
        with proc.stdout:
            data=proc.stdout.read(cap+1)
            if len(data)>cap: proc.kill()
            else: result.append(data)
    reader=threading.Thread(target=read,daemon=True); reader.start()
    try: proc.wait(timeout=6)
    except subprocess.TimeoutExpired: proc.kill(); proc.wait()
    reader.join(timeout=1)
    return result[0] if result and proc.returncode==0 else None


def _history_field(raw, fallback):
    # Subjects and author names are displayed, never source lines or addresses.
    try: s=raw.decode('utf-8')
    except UnicodeDecodeError: return fallback
    if re.search(r'[\x00-\x1f\x7f@]|(?:^|\s)(?:/|[a-zA-Z]:[\\/]|~/)|(?:token|password|secret|api[_-]?key)\s*[:=]|(?:gh[pousr]_|github_pat_|sk-[A-Za-z0-9]{16}|AKIA[A-Z0-9]{12}|-----BEGIN)',s,re.I):
        return fallback
    return s.strip()[:100] or fallback


def git_history(root, allowed, present, prefix=''):
    # No rename detection; a moved path is counted as removal + addition.
    raw=_git(root,['log','-n','100','--no-ext-diff','--no-textconv','--no-notes','--no-renames',
                   '--format=%x00COMMIT%x00%an%x00%s%x00','--name-status','-z','HEAD','--',*([prefix] if prefix else [])],2*1024*1024)
    if raw is None: return None
    own_layout=_repoquest_layout(present)
    authors,changed,deleted=Counter(),Counter(),{}
    latest={}
    parts=raw.split(b'\0'); i=0; subject=None
    while i<len(parts):
        item=parts[i].lstrip(b'\n'); i+=1
        if not item: continue
        if item==b'COMMIT' and i+1<len(parts):
            author=_history_field(parts[i],'Contributor'); subject=_history_field(parts[i+1],None)
            authors[author]+=1; i+=2; continue
        if item not in (b'A',b'M',b'D',b'T',b'U',b'X',b'B') or i>=len(parts): continue
        full=os.fsdecode(parts[i]); i+=1
        if not full.startswith(prefix) or not lang_for(full): continue
        path=full[len(prefix):]
        if not lang_for(path) or (own_layout and _generated_output(path)): continue
        if item==b'D' and path not in present and not os.path.lexists(root/full): deleted.setdefault(path,subject or 'Commit')
        elif path in allowed:
            changed[path]+=1
            # The first log entry is the latest one recorded for this path.
            # A redacted subject stays absent; do not substitute an older one.
            latest.setdefault(path,subject)
    return {
        'contributors':[{'name':k,'commits':v} for k,v in sorted(authors.items(),key=lambda x:(-x[1],x[0]))[:20]],
        'deleted':[{'path':k,'subject':deleted[k]} for k in sorted(deleted)[:50]],
        'changed':[{'path':k,'count':v} for k,v in sorted(changed.items(),key=lambda x:(-x[1],x[0]))[:50]],
        'last_changed':[{'path':k,'subject':v} for k,v in sorted(latest.items()) if v is not None],
    }


def _checkout_context(root):
    """Find the nearest checkout marker by lstat, not by following gitfiles."""
    for candidate in (root,*root.parents):
        try:
            st=(candidate/'.git').lstat()
        except FileNotFoundError:
            continue
        except OSError:
            return None,'',True
        rel=root.relative_to(candidate).as_posix()
        if not stat.S_ISDIR(st.st_mode) or rel=='.git' or rel.startswith('.git/'):
            return None,'',True
        return candidate,'' if rel=='.' else rel+'/',False
    return None,'',False


def scan_repo(path, name=None, history=True, commit=None, max_files=MAX_FILES, per_file=PER_FILE, max_bytes=MAX_BYTES, exclude=()):
    root=Path(path).absolute()
    if root.is_symlink() or not root.is_dir(): raise ValueError('scan path must be a real directory')
    root=root.resolve()
    git_root,prefix,unsafe=_checkout_context(root)
    allow=set() if unsafe else None; list_failed=False
    if git_root is not None:
        names=_git(git_root,['ls-files','-z','--cached','--others','--exclude-standard','--',*([prefix] if prefix else [])],16*1024*1024)
        if names is None: list_failed=True; allow=set()
        else:
            allow={p[len(prefix):] for b in names.split(b'\0') if b for p in [os.fsdecode(b)]
                   if p.startswith(prefix) and lang_for(p) and lang_for(p[len(prefix):])}
    entries,missed,nested=([],False,False) if unsafe or list_failed else _entries(root,set(exclude),allow)
    if git_root is not None and commit is None:
        head=_git(git_root,['rev-parse','--verify','HEAD^{commit}'],128)
        if head and re.fullmatch(rb'[0-9a-f]{40,64}\n?',head): commit=head.decode('ascii').strip()
    world=_assemble(entries,lambda p,size,want:_read_bounded(root,p,size,want),root.name if name is None else name,commit,max_files,per_file,max_bytes)
    if unsafe:
        world['warnings'].append('Unsupported or inaccessible Git metadata; checkout files were not read. Use an ordinary local checkout.')
        world['repo']['truncated']=True
    if list_failed:
        world['warnings'].append('Git file list unavailable; checkout files were not read.')
        world['repo']['truncated']=True
    if missed:
        world['warnings'].append('Some directories could not be listed.'); world['repo']['truncated']=True
    if nested:
        world['warnings'].append('Nested checkout directories were not read; scan them separately.')
        world['repo']['truncated']=True
    if git_root is not None and history and commit and not list_failed:
        world['history']=git_history(git_root,{r['path'] for r in world['files']},{p for p,_,_ in entries},prefix)
        if world['history'] is None: world['warnings'].append('Git history unavailable within the scan budget.')
        else: world['warnings'].append('History names and commit subjects use best-effort redaction. Review before sharing or use --no-history.')
    return world


_MACOS_ROOT = Path("/")


def _check_output(path):
    path = Path(path).absolute()
    # macOS exposes its own /var and /tmp through fixed root-level aliases.
    # Rewrite only those exact links; never resolve user-controlled ancestors.
    # Keep this check in sync with build.py (both scripts run in isolation).
    if sys.platform == "darwin":
        for name in ("var", "tmp"):
            alias = _MACOS_ROOT / name
            if path == alias or alias in path.parents:
                target = _MACOS_ROOT / "private" / name
                if alias.is_symlink() and os.readlink(alias) in ("private/" + name, str(target)):
                    path = target / path.relative_to(alias)
                break
    if any(p.is_symlink() for p in (path,*path.parents)):
        raise ValueError('refusing a symlink output path')
    return path


def save_world(output, data):
    """Publish a new JSON or accept identical bytes, never replace existing data."""
    output=_check_output(output)
    def same():
        _check_output(output)
        flags=os.O_RDONLY|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_NONBLOCK',0)|getattr(os,'O_BINARY',0)
        if not output.is_file(): raise ValueError('existing output is not a regular file')
        with os.fdopen(os.open(output,flags),'rb') as stream:
            info=os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size!=len(data) or stream.read(len(data))!=data:
                raise ValueError('output exists and differs; choose a new JSON path')
    if output.exists():
        same()
        return
    with tempfile.NamedTemporaryFile(dir=output.parent,delete=False) as temp:
        name=Path(temp.name)
        try: temp.write(data)
        except BaseException:
            temp.close(); name.unlink(missing_ok=True); raise
    try:
        try: os.link(name,output)
        except FileExistsError: same()
        except OSError as exc:
            if exc.errno not in (errno.EPERM,errno.ENOTSUP,errno.EOPNOTSUPP,errno.ENOSYS): raise
            try: target=output.open('xb')
            except FileExistsError: same()
            else:
                with target: target.write(data)
    finally:
        name.unlink(missing_ok=True)


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('path',nargs='?',default='.')
    p.add_argument('-o','--output',type=Path,help='new output or identical existing JSON (default: stdout)')
    p.add_argument('--name',help='display name (default: directory name)')
    p.add_argument('--commit',help='override the displayed commit with a hexadecimal identifier')
    p.add_argument('--no-history',action='store_true',help='omit the local Git history summary')
    p.add_argument('--max-files',type=int,default=MAX_FILES)
    p.add_argument('--per-file',type=int,default=PER_FILE,metavar='BYTES')
    p.add_argument('--max-bytes',type=int,default=MAX_BYTES)
    p.add_argument('--exclude',action='append',default=[],metavar='RELATIVE_PATH')
    a=p.parse_args(argv)
    try:
        if a.output:
            a.output=_check_output(a.output)
            try: a.exclude.append(a.output.resolve().relative_to(Path(a.path).resolve()).as_posix())
            except ValueError: pass
        world=scan_repo(a.path,name=a.name,history=not a.no_history,commit=a.commit,
                        max_files=a.max_files,per_file=a.per_file,max_bytes=a.max_bytes,exclude=a.exclude)
        data=json.dumps(world,ensure_ascii=True,indent=2)+'\n'
        if a.output: save_world(a.output,data.encode('utf-8'))
        else: sys.stdout.write(data)
    except (OSError,ValueError) as exc: p.error(str(exc))
    return 0


if __name__=='__main__':
    raise SystemExit(main())
