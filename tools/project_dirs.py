"""Collect launch hints for the requested development servers."""
import json
import os
import sys
import psutil


def inspect(pid, born):
    proc = psutil.Process(pid)
    if abs(proc.create_time() - (born - 116444736000000000) / 10000000) > 0.001:
        return None
    result = {}
    try:
        result['cwd'] = proc.cwd()
    except psutil.Error:
        pass
    try:
        result['runtime'] = proc.exe()
        if proc.name().lower() == 'python.exe':
            result['python'] = result['runtime']
        parents = proc.parents()[:4]
    except psutil.Error:
        parents = []
    for parent in parents:
        try:
            name = parent.name().lower()
            if name == 'cmd.exe':
                continue
            if name not in ('node.exe', 'bun.exe', 'deno.exe', 'python.exe',
                            'pnpm.exe', 'yarn.exe', 'java.exe', 'dotnet.exe'):
                break
            result.setdefault('parent', parent.cwd())
            args = parent.cmdline()
            if name == 'node.exe' and len(args) > 1:
                cli = os.path.basename(args[1]).lower()
                manager = {'npm-cli.js': 'npm', 'pnpm.cjs': 'pnpm',
                           'pnpm.js': 'pnpm', 'yarn.js': 'yarn',
                           'yarn.cjs': 'yarn'}.get(cli)
                if not manager:
                    break
                args = args[2:]
            elif name in ('pnpm.exe', 'yarn.exe', 'bun.exe'):
                manager = name[:-4]
                args = args[1:]
            else:
                break
            result['launcher'] = [manager, *args]
            break
        except psutil.Error:
            break
    return result if proc.is_running() else None


results = {}
for item in sys.argv[1:]:
    try:
        results[item] = inspect(*map(int, item.split(':')))
    except (psutil.Error, OSError, ValueError):
        continue
print(json.dumps(results, ensure_ascii=True))
