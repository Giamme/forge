"""Which names of Python's own modules that forge uses does this Python not have? names.py ROOT"""
import ast, importlib, sys
from pathlib import Path
root = Path(sys.argv[1])
MODULES = ('os', 'signal', 'time', 'socket', 'shutil', 'select', 'stat', 'errno', 'subprocess', 'tempfile', 'threading', 'sys', 'ctypes', 'math', 'locale', 'platform', 'mimetypes', 'json', 'hashlib', 'itertools', 'functools', 'contextlib', 'datetime', 'io', 'string', 'textwrap', 'types', 'inspect', 'http.client', 'urllib.parse', 'urllib.request')
ours = {p.stem for p in [*root.glob('scripts/**/*.py'), *root.glob('scripts/*'), *root.glob('ui/*')]} | {'attribute', 'review'}


def stdlib(name):
    return name.split('.')[0] not in ours


missing = {}
imports = {}
for path in sorted([*root.glob('scripts/**/*.py'), *root.glob('ui/forge_ui/**/*.py')]):
    try:
        tree = ast.parse(path.read_text(encoding='utf-8'))
    except SyntaxError as error:
        print('cannot be read:', path, error); continue
    names = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for one in node.names:
                names[one.asname or one.name] = one.name
                try: importlib.import_module(one.name) if stdlib(one.name) else None
                except AttributeError: pass
                except ImportError as error: imports.setdefault(f'{one.name}: {error}', []).append(f'{path.relative_to(root).as_posix()}:{node.lineno}')
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            try:
                module = importlib.import_module(node.module) if stdlib(node.module) else None
            except ImportError as error:
                imports.setdefault(f'{node.module}: {error}', []).append(f'{path.relative_to(root).as_posix()}:{node.lineno}'); continue
            for one in node.names:
                if module is not None and one.name != '*' and not hasattr(module, one.name):
                    imports.setdefault(f'{node.module}.{one.name}', []).append(f'{path.relative_to(root).as_posix()}:{node.lineno}')
    for node in ast.walk(tree):
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and names.get(node.value.id) in MODULES:
            module = importlib.import_module(names[node.value.id])
            if not hasattr(module, node.attr):
                missing.setdefault(f'{names[node.value.id]}.{node.attr}', []).append(f'{path.relative_to(root).as_posix()}:{node.lineno}')
print(sys.version)
for title, found in (('names that are not there', missing), ('modules and names that cannot be imported', imports)):
    print(f'== {title}')
    for name, where in sorted(found.items()):
        print(f'  {name}: {len(where)}: {" ".join(where[:14])}{" ..." if len(where) > 14 else ""}')
