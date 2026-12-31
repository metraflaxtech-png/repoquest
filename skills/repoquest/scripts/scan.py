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
         'readme':'Text','changelog':'Text','go.mod':'Config','go.work':'Config','gemfile':'Ruby',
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


def _local(*parts):
    if any(not isinstance(v,str) or re.search(r'^(?:/|[a-z]+:)|[\\\0]',v,re.I) for v in parts): return None
    path=join(*parts)
    return None if path=='..' or path.startswith('../') else '' if path=='.' else path


def _near(tree,d,names):
    while True:
        for name in names:
            path=posixpath.join(d,name)
            if path in tree: return path
        if not d: return None
        d=posixpath.dirname(d)


def _js_file(tree,base):
    if base is None: return None
    if base in tree: return base
    stem,ext=posixpath.splitext(base)
    for alt in {'.js':('.ts','.tsx'),'.jsx':('.tsx',),'.mjs':('.mts',),'.cjs':('.cts',)}.get(ext,()):
        if stem+alt in tree: return stem+alt
    return next((s+e for s in (base,base+'/index' if base else 'index') for e in JS_EXT if s+e in tree),None)


def _star(s,key):
    if not isinstance(key,str) or len(key)>1024: return None
    a,sep,b=key.partition('*')
    if not sep: return '' if key==s else None
    return s[len(a):len(s)-len(b)] if '*' not in b and len(s)>=len(a)+len(b) and s.startswith(a) and s.endswith(b) else None


def _mapping(m,s):
    if not isinstance(m,dict): return None
    if s in m: return m[s],''
    found=sorted(((k,k.find('*'),len(k)) for k in m if _star(s,k) is not None),key=lambda t:(-t[1],-t[2]))
    return (m[found[0][0]],_star(s,found[0][0])) if found else None


def _workspace_match(path,patterns):
    if not isinstance(patterns,list) or len(patterns)>256: return False
    parts=path.split('/'); result=False
    for g in patterns:
        if not isinstance(g,str) or len(g)>512: continue
        neg=g.startswith('!'); g=g[int(neg):]
        if g.startswith('./'): g=g[2:]
        states={0}
        for segment in g.rstrip('/').split('/'):
            states=({j for i in states for j in range(i,len(parts)+1)} if segment=='**' else
                    {i+1 for i in states if i<len(parts) and _star(parts[i],segment) is not None})
        if len(parts) in states: result=not neg
    return result


class _ImportRoots:
    """Only infer named imports from project metadata actually read."""
    def __init__(self,tree):
        self.tree=tree; self.js={}; self.go={}; self.ws={}; self.names=defaultdict(list); self.configs={}; self.members={}
        self.builtins=set()

    def observe(self,p,lines):
        # A runtime's module registry is evidence; a lib directory isn't.
        if (re.search(r'(?:^|/)lib/internal/bootstrap/[^/]+\.js$',p)
                and any(re.fullmatch(r"""(?:(?:const\s+\{[\w,\s]*)?}\s*=\s*)?internalBinding\((['"])builtins\1\);""",s,re.ASCII) for s in lines)
                and any(re.match(r'^class BuiltinModule\s*\{',s) for s in lines)
                and any(re.match(r'^function requireBuiltin\(\w+\)\s*\{',s,re.ASCII) for s in lines)):
            self.builtins.add(p.rsplit('/',3)[0])
        if not re.search(r'(?:^|/)(?:package\.json|[tj]sconfig(?:[.-][\w.-]+)?\.json|go\.mod|go\.work|pnpm-workspace\.yaml)$',p,re.ASCII):return
        d=posixpath.dirname(p)
        if p.endswith(('go.mod','go.work')):
            name=None; replaces={}; uses=[]; requires={}; block=''
            for line in lines:
                line=re.sub(r'\s*//.*$','',line).strip()
                if line==')': block=''; continue
                head=re.fullmatch(r'(module|require|replace|use)\s*\(',line)
                if head: block=head[1];continue
                m=re.fullmatch(r'(module|require|replace|use)\s+(.+)',line); key,rhs=m.groups() if m else (block,line)
                if key=='module' and p.endswith('go.mod') and (v:=re.fullmatch(r'"?([^"\s]+)"?',rhs)):name=v[1]
                if key=='require' and p.endswith('go.mod') and (v:=re.fullmatch(r'([^\s]+)\s+(v\d+\.\d+\.\d+(?:[-+][\w.+-]+)?)',rhs,re.ASCII)):requires[v[1]]=v[2]
                if key=='replace' and (v:=re.fullmatch(r'(\S+)(?:\s+(v\S+))?\s+=>\s+(.+)',rhs)):
                    dest=re.fullmatch(r'"?(\.{1,2}(?:/[^"\s]+)?)"?',v[3])
                    replaces[v[1]+(' '+v[2] if v[2] else '')]=dest[1] if dest else None
                if key=='use' and p.endswith('go.work') and (v:=re.fullmatch(r'"?(\.{1,2}(?:/[^"\s]+)?)"?',rhs)):uses.append(v[1])
            self.go[p]=(name,replaces,uses,requires)
        elif p.endswith('pnpm-workspace.yaml'):
            patterns=[]; inside=False
            for line in lines:
                if re.fullmatch(r'packages:\s*',line): inside=True;continue
                if inside and (m:=re.fullmatch(r'''\s+-\s+(?:'([^']+)'|"([^"]+)"|([^\s#]+))\s*''',line)): patterns.append(next(v for v in m.groups() if v is not None))
                elif inside and re.match(r'\S',line):break
            self.ws[p]=patterns
        else:
            try: data=json.loads(re.sub(r'"(?:\\.|[^"\\])*"|,(?=\s*[}\]])',lambda m:'' if m[0]==',' else m[0],'\n'.join(lines)))
            except (ValueError,RecursionError): data=None
            self.js[p]=data if isinstance(data,dict) else {}
            if p.endswith('package.json') and isinstance(data,dict):
                if isinstance(data.get('name'),str): self.names[data['name']].append(d)
                ws=data.get('workspaces')
                if isinstance(ws,(dict,list)): self.ws[p]=ws if isinstance(ws,list) else ws.get('packages')
        self.configs.clear();self.members.clear()

    def workspace(self,p,d):
        if _near(self.tree,posixpath.dirname(p),['package.json'])==_local(d,'package.json'):return True
        key=(posixpath.dirname(p),d)
        if key not in self.members:
            yes=False
            for f,pats in self.ws.items():
                wd=posixpath.dirname(f); prefix=wd+'/' if wd else ''
                if p.startswith(prefix) and d.startswith(prefix) and _workspace_match(d[len(prefix):],pats):yes=True;break
            self.members[key]=yes
        return self.members[key]

    def config(self,p):
        if p in self.configs:return self.configs[p]
        start=p; stack=[];seen=set()
        while p and len(stack)<12 and p not in seen:
            seen.add(p);c=self.js.get(p)
            if not c:break
            d=posixpath.dirname(p);stack.append((d,c));e=c.get('extends')
            p=_local(d,e) if isinstance(e,str) and re.match(r'^\.{1,2}/',e) else None
            if p and not p.endswith('.json'):p+='.json'
        base=aliases=anchor=None;has_base=False
        for d,c in reversed(stack):
            o=c.get('compilerOptions')
            if not isinstance(o,dict):continue
            if isinstance(o.get('baseUrl'),str):has_base=True;base=_local(d,o['baseUrl'])
            if isinstance(o.get('paths'),dict):aliases=o['paths'];anchor=d
        self.configs[start]=(base,aliases,base if has_base else anchor)
        return self.configs[start]

    def js_file(self,p,s,kind):
        d=posixpath.dirname(p)
        if s in ('.','..') or re.match(r'^\.{1,2}/',s):return _js_file(self.tree,_local(d,s))
        if not re.fullmatch(r'(?:[\w@#~.-]+)(?:/[\w@#~.+-]+)*',s,re.ASCII) or any(v in ('.','..') for v in s.split('/')):return None
        if self.builtins and kind=='require' and p.endswith('.js'):
            root=d
            while root and root not in self.builtins:root=posixpath.dirname(root)
            scope=_near(self.tree,d,['package.json'])
            if root and not (scope and scope.startswith(root+'/')) and not p.startswith(root+'/internal/deps/'):
                target=root+'/'+s+'.js'
                if target not in self.tree or target.startswith(root+'/internal/deps/'):return None
                return target if _near(self.tree,posixpath.dirname(target),['package.json'])==scope else None
        cfg=_near(self.tree,d,['tsconfig.json','jsconfig.json'])
        if cfg:
            base,aliases,anchor=self.config(cfg);a=_mapping(aliases,s)
            if a and anchor is not None and isinstance(a[0],list):
                for t in a[0]:
                    if isinstance(t,str) and (r:=_js_file(self.tree,_local(anchor,t.replace('*',a[1],1)))): return r
            if base is not None and (r:=_js_file(self.tree,_local(base,s))):return r
        m=re.match(r'^(?:@[\w.-]+/)?[\w.-]+(?=/|$)',s,re.ASCII)
        if not m:return None
        name=m[0];dirs=[k for k in self.names.get(name,()) if self.workspace(p,k)]
        if len(dirs)!=1:return None
        root=dirs[0];pkg=self.js[_local(root,'package.json')];sub=s[len(name)+1:]
        if 'exports' in pkg:
            v=pkg['exports'];wild=''
            if isinstance(v,dict) and any(k.startswith('.') for k in v):
                a=_mapping(v,'./'+sub if sub else '.')
                if not a:return None
                v,wild=a
            elif sub:return None
            for _ in range(8):
                if not isinstance(v,dict):break
                nxt=None
                for k,t in v.items():
                    if k in ('types','import' if kind=='require' else 'require'):continue
                    if k not in ('default',kind):return None
                    nxt=t;break
                v=nxt
            if not isinstance(v,str) or not v.startswith('./') or '..' in v.split('/'):return None
            target=_local(root,v.replace('*',wild))
            if target in self.tree:return target
            if target and re.search(r'\.[cm]?tsx?$',p):
                stem,ext=posixpath.splitext(target)
                for suffix in {'.js':('.ts','.tsx'),'.jsx':('.tsx',),'.mjs':('.mts',),'.cjs':('.cts',)}.get(ext,()):
                    if stem+suffix in self.tree:return stem+suffix
            return None
        return _js_file(self.tree,_local(root,sub or (pkg['main'] if isinstance(pkg.get('main'),str) else 'index')))

    def go_dir(self,p,ref):
        if not re.fullmatch(r'[\w.+~-]+(?:/[\w.+~-]+)*',ref,re.ASCII) or any(x in ('.','..') for x in ref.split('/')):return None
        scope=_near(self.tree,posixpath.dirname(p),['go.mod']); mod=self.go.get(scope)
        if not mod or not mod[0]:return None
        work_path=_near(self.tree,posixpath.dirname(p),['go.work']);work=self.go.get(work_path);root=posixpath.dirname(scope);matches=[]
        # The toolchain's std module uses unprefixed standard imports.
        std=(root if mod[0]=='std' and re.search(r'(?:^|/)src$',root) else
             posixpath.dirname(root) if mod[0]=='cmd' and re.search(r'(?:^|/)src/cmd$',root) else None)
        if std and '.' not in ref.split('/')[0] and not re.match(r'^cmd(?:/|$)',ref):
            manifest=std+'/go.mod'
            if self.go.get(manifest,(None,))[0]!='std':return None
            if re.match(r'^(?:std|C)(?:/|$)',ref) or 'vendor' in ref.split('/'):return None
            path=std+'/'+ref;internal=(path+'/').rfind('/internal/')
            if internal>=0 and not p.startswith(path[:internal+1]):return None
            return path if _near(self.tree,path,['go.mod'])==manifest else None
        def offer(key,d):
            if d is not None and (ref==key or ref.startswith(key+'/')):matches.append((key,d))
        def declare(key,d):
            if d is not None and key in mod[3] and (target:=self.go.get(_local(d,'go.mod'))) and target[0]==key:offer(key,d)
        in_work=False
        if work:
            wd=posixpath.dirname(work_path);uses=[_local(wd,s) for s in work[2]]
            in_work=root in uses
            if in_work:
                for d in uses:
                    if d is not None and (nested:=self.go.get(_local(d,'go.mod'))) and nested[0]:offer(nested[0],d)
        longest=0;key=ref
        while key:
            if key in mod[3]:
                longest=max(longest,len(key));exact=key+' '+mod[3][key]
                for replace,d in ([(work[1],wd)] if in_work else [])+[(mod[1],root)]:
                    choice=exact if exact in replace else key
                    if choice not in replace:continue
                    if replace[choice] is not None:declare(key,_local(d,replace[choice]))
                    break
            key=posixpath.dirname(key)
        offer(mod[0],root)
        if not matches:return None
        key,d=max(matches,key=lambda kv:len(kv[0]))
        if len(key)<longest or any(k==key and other!=d for k,other in matches):return None
        path=_local(d,ref[len(key):].lstrip('/'))
        if path is None:return None
        boundary=_near(self.tree,path,['go.mod'])
        return None if boundary and posixpath.dirname(boundary)!=d else path


def _bindings(code,names,js,factories=()):
    """Return a query for locally shadowed bindings at masked-source offsets."""
    from bisect import bisect_left
    pairs={};braces=[];parents={};parens=[];stack=[];blocks=[];ranges=defaultdict(list);functions=[]
    for m in re.finditer(r'[()[\]{}]',code):
        c=m[0];i=m.start()
        if c in '([{':
            stack.append((c,i))
            if c=='(':parens.append(i)
            if c=='{':
                parents[i]=blocks[-1] if blocks else -1
                blocks.append(i);braces.append(i)
        elif stack and stack[-1][0]=='([{'[')]}'.index(c)]:
            _,a=stack.pop();pairs[a]=i
            if c=='}':blocks.pop()
    def end(i):return pairs.get(i,len(code))
    def block_at(pos):
        i=bisect_left(braces,pos)-1;b=braces[i] if i>=0 else -1
        while b>=0 and end(b)<pos:b=parents[b]
        return b
    def add(n,a,b):
        if n in names:ranges[n].append((a,b))
    def after(i):
        while i<len(code) and code[i].isspace():i+=1
        return i
    def expr(i,jsexpr=False):
        while i<len(code):
            c=code[i]
            if c in '([{':i=end(i)+1;continue
            if c in ')]};\n' or jsexpr and c==',':break
            i+=1
        return i
    def arrow(n,i):
        i=after(i);add(n,i,end(i) if code[i:i+1]=='{' else expr(i,True))
    for a in parens:
        if a not in pairs:continue
        z=pairs[a];lead=code[max(0,a-180):a];m=re.search(r'([A-Za-z_$][\w$]*)\s*$',lead,re.ASCII);prev=m[1] if m else ''
        b=after(z+1);is_arrow=js and code.startswith('=>',b)
        if js:
            if prev in ('if','while','switch','for','with') or not is_arrow and code[b:b+1]!='{':continue
        else:
            if not re.search(r'\bfunc\s*(?:[A-Za-z_]\w*\s*)?$|\)\s*[A-Za-z_]\w*\s*$',lead,re.ASCII):continue
            if code[b:b+1]!='{':
                at=code.find('{',b,b+1001)
                if at<0 or re.search(r'[;=]',code[b:at]):continue
                b=at
        if not is_arrow:functions.append((b,end(b)))
        for part in code[a+1:z].split(','):
            if m:=re.match(r'^\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)(?=\s|[:,=]|$)',part,re.ASCII):
                if is_arrow:arrow(m[1],b+2)
                else:add(m[1],b,end(b))
            if js and re.match(r'^\s*\{',part):
                for name in names:
                    if re.search(r'(?:^|[,{])\s*'+re.escape(name)+r'\s*(?=[,}=]|$)',part):
                        if is_arrow:arrow(name,b+2)
                        else:add(name,b,end(b))
    if js:
        for m in re.finditer(r'\b(require)\s*=>',code):arrow(m[1],m.end())
        for m in re.finditer(r'\b(const|let|var|class|function)\s+(require)\b',code):
            b=block_at(m.start()) if m[1]!='var' else max((a for a,z in functions if a<m.start()<z),default=-1)
            if m[1]=='const' and b<0:
                init=re.match(r'^\s*=\s*([A-Za-z_$][\w$]*)\s*\(\s*import\s*\.\s*meta\s*\.\s*url\s*\)\s*(?:;|$)',code[m.end():],re.ASCII)
                if init and init[1] in factories:continue
            add(m[2],b,end(b))
    else:
        for m in re.finditer(r':=|\bvar\s+([A-Za-z_]\w*)',code,re.ASCII):
            lhs=[m[1]] if m[1] else [];j=m.start()-1
            if not lhs:
                while j>=0:
                    while j>=0 and code[j].isspace():j-=1
                    z=j+1
                    while j>=0 and (code[j].isascii() and code[j].isalnum() or code[j]=='_'):j-=1
                    if j+1==z:break
                    lhs.append(code[j+1:z])
                    while j>=0 and code[j].isspace():j-=1
                    if j<0 or code[j]!=',':break
                    j-=1
            if not any(n in names for n in lhs):continue
            b=block_at(m.start());right=m.end();start=expr(right);until=end(b)
            left=max(code.rfind(';',0,m.start()),code.rfind('\n',0,m.start()),b)+1
            if re.search(r'\b(?:if|for|switch)\b',code[left:m.start()]):
                body=code.find('{',start if code[start:start+1]==';' else right,until)
                if body>=0:until=end(body);start=min(start,body)
            for n in lhs:add(n,start,until)
    return lambda name,i:any(a<=i<=b for a,b in ranges.get(name,()))


def _literal_js(lines,masks):
    code='\n'.join(lines);mask='\n'.join(masks)
    pattern=r"""\b(from|import|require)\s*(\(\s*)?(["'])([^"'\r\n\\]+)\3"""
    factories=set()
    for m in re.finditer(r"""(?:^|\n)\s*(import)\s*\{([^}]*)\}\s*from\s*(["'])(?:node:)?module\3""",code,re.ASCII):
        if 'import' not in mask[m.start():m.start()+m[0].index('{')]:continue
        for item in m[2].split(','):
            if f:=re.fullmatch(r'\s*createRequire(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*',item,re.ASCII):factories.add(f[1] or 'createRequire')
    shadows=_bindings(mask,{'require'},True,factories) if 'require' in mask else lambda n,i:False
    for m in re.finditer(pattern,code,re.ASCII):
        if not mask[m.start():m.start()+1].strip() or m[1]=='require' and shadows('require',m.start()):continue
        before=m.start()-1
        while before>=0 and mask[before].isspace():before-=1
        if before>=0 and mask[before] in '.#$':continue
        if m[1]=='require' and not m[2] or m[1]=='from' and m[2]:continue
        if m[2]:
            j=m.end()
            while j<len(code) and code[j].isspace():j+=1
            if j==len(code) or mask[j]!=')' and not (m[1]=='import' and mask[j]==','):continue
        yield m[4],'require' if m[1]=='require' else 'import'


def _go_selectors(code):
    # A field in a chain such as obj.util.Value cannot be a package qualifier.
    for m in re.finditer(r'\b([A-Za-z_]\w*)\s*\.\s*([A-Z]\w*)',code,re.ASCII):
        before=m.start()-1
        while before>=0 and code[before].isspace():before-=1
        if before<0 or code[before]!='.':yield m


def _resolved_imports(p, lang, lines, masks, paths, dirs, packages, roots, go_defs=None):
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
    if lang in ('JavaScript','TypeScript'):
        for ref,kind in _literal_js(lines,masks):
            q=roots.js_file(p,ref,kind)
            if q in paths:hits.add(q)
        return hits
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
        elif lang=='Go':
            if re.match(r'^\s*import\s*\(',bare): go_block=True
            if go_block or re.match(r'^\s*import(?:\s|$)',bare):
                for match in re.finditer(r'["\x60]([^"\x60]+)["\x60]',ln):
                    dest=roots.go_dir(p,match[1])
                    if dest is None:continue
                    if go_defs is not None:
                        decl=go_defs.get(dest)
                        if not decl or len(decl[0])!=1 or 'main' in decl[0]: continue
                        hits.update(q for q in decl[2] if q!=p)
                        prefix=re.sub(r'^import(?:\s*\()?\s*','',ln[:match.start()].strip()).strip()
                        alias=prefix or next(iter(decl[0]))
                        if alias!='_' and re.fullmatch(r'[A-Za-z_]\w*',alias,re.ASCII): go_aliases[alias]=decl[1]
                    elif dest not in seen_go_dirs:
                        seen_go_dirs.add(dest)
                        hits.update(q for q in dirs.get(dest,()) if q.endswith('.go') and not q.endswith('_test.go') and q!=p)
            if go_block and ')' in bare: go_block=False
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
        code='\n'.join(masks);shadows=_bindings(code,set(go_aliases),False)
        for m in _go_selectors(code):
            defs=go_aliases.get(m[1],{}).get(m[2],())
            if len(defs)==1 and not shadows(m[1],m.start()):hits.update(q for q in defs if q!=p)
    return hits


def dependency_graph(rows, lines, masks, known_paths=None, constrained=()):
    paths = {r['path'] for r in rows}
    langs = {r['path']: r['language'] for r in rows}
    declarations = {r['path']:r['symbols'] for r in rows}
    dirs = defaultdict(list)
    packages, roots = defaultdict(list), _ImportRoots(paths if known_paths is None else known_paths)
    go_counts=Counter(posixpath.dirname(p) for p in roots.tree if p.endswith('.go') and not p.endswith('_test.go'))
    go_defs=defaultdict(lambda:(set(),defaultdict(set),set()))
    def depth(ln):return sum(ln.count(c) for c in '([{')-sum(ln.count(c) for c in ')]}')
    for p in sorted(paths):
        d=posixpath.dirname(p); dirs[d].append(p)
        lang=langs[p]
        roots.observe(p,lines[p])
        if lang=='Go' and not p.endswith('_test.go'):
            # A build-tagged command beside a library is not part of its package.
            if p in constrained and any(re.match(r'^package\s+main\b',s,re.ASCII) for s in masks[p]):continue
            names,decl,anchors=go_defs[d];group=False;nesting=0
            unconditional=p not in constrained and not re.search(r'_(?:aix|android|darwin|dragonfly|freebsd|illumos|ios|js|linux|netbsd|openbsd|plan9|solaris|wasip1|windows|386|amd64|arm(?:64)?|loong64|mips\w*|ppc\w*|riscv\w*|s390x|sparc\w*|wasm)\.go$',p,re.ASCII)
            if unconditional and go_counts[d]==1:anchors.add(p)
            for ln in masks[p]:
                if unconditional and re.match(r'^func\s+init\s*\(\s*\)',ln):anchors.add(p)
                if group and nesting>0:nesting+=depth(ln);continue
                if m:=re.match(r'^package\s+(\w+)',ln,re.ASCII): names.add(m[1])
                if re.match(r'^(?:const|var|type)\s*\(\s*$',ln):group=True;continue
                if group and re.match(r'^\s*\)',ln):group=False;continue
                if group:nesting+=depth(ln)
                pattern=r'^\s+([A-Z]\w*)\b' if group else r'^(?:type|func|var|const)\s+([A-Z]\w*)\b'
                if m:=re.match(pattern,ln,re.ASCII):decl[m[1]].add(p)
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
        hits=_resolved_imports(p,lang,lines[p],masks[p],paths,dirs,packages,roots,go_defs)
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
        self.eligible_targets=set(); self.dirs=defaultdict(list); self.roots=_ImportRoots(self.tree); self.hints=defaultdict(list)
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
        self.roots.observe(p,lines)
        hits=_resolved_imports(p,lang,lines,masks,self.tree,self.dirs,self.hints,self.roots)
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
    rows,lines,masks=[],{},{};constrained=set()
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
        if lang=='Go' and re.search(r'^\s*//(?:go:build|\s*\+build)\s',source,re.M):constrained.add(p)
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
    graph,edge_limit=dependency_graph(rows,lines,masks,by_path.keys(),constrained); incoming={p:[] for p in graph}; groups=defaultdict(list)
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
