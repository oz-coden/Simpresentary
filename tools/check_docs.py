"""Dependency-free checks for Phase 0 documents and evidence metadata."""
from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
errors = []
required = ['README.md', 'AGENTS.md', 'docs/vision.md', 'docs/architecture.md',
            'docs/roadmap.md', 'docs/research/simpludify.md', 'docs/research/scenistry.md',
            'docs/research/reuse-strategy.md', 'docs/validation/integration-scenarios.md',
            'docs/validation/phase-0-report.md', 'docs/validation/requirements-matrix.md']
required += ['docs/specs/' + n + '.md' for n in
             ['runtime', 'determinism', 'time-model', 'state-machine', 'events',
              'scene-graph', 'animation', 'camera', 'renderer', 'project-format',
              'speaker-notes', 'session', 'editor', 'authoring', 'security', 'export']]
for name in required:
    if not (ROOT / name).is_file(): errors.append(f'missing: {name}')
markdown = sorted(ROOT.rglob('*.md'))
links = 0
for path in markdown:
    text = path.read_text(encoding='utf-8')
    if not text.startswith('# '): errors.append(f'missing title: {path.relative_to(ROOT)}')
    if any(ord(c) < 32 and c not in '\n\t\r' for c in text):
        errors.append(f'control character: {path.relative_to(ROOT)}')
    if text.count('```') % 2: errors.append(f'unclosed code fence: {path.relative_to(ROOT)}')
    for target in re.findall(r'\]\(([^)]+)\)', text):
        if re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', target) or target.startswith('#'): continue
        target = target.split('#')[0]
        if not target: continue
        links += 1
        resolved = (path.parent / target).resolve()
        if not resolved.is_relative_to(ROOT) or not resolved.exists():
            errors.append(f'broken local link: {path.relative_to(ROOT)} -> {target}')
    if re.search(r'\b(TODO|TBD|FIXME)\b', text):
        errors.append(f'unresolved placeholder: {path.relative_to(ROOT)}')
manifest = json.loads((ROOT/'docs/research/source-manifest.json').read_text())
expected = {'oz-coden/Simpresentary':'aa1364546e4644b55bfa58fc9757adfa6cdcaaf1',
            'oz-coden/Simpludify':'805bfd1e653d375c257d85421366d36045a77cce',
            'oz-coden/Scenistry':'59c3d3c237dc1ecc824952595b5203fee2d87294'}
for repo in manifest['repositories']:
    if expected.get(repo['repository']) != repo['commit']: errors.append('source commit mismatch')
    if repo['treeTruncated']: errors.append('truncated source tree')
    paths = [item['path'] for item in repo['downloaded']]
    if len(paths) != len(set(paths)): errors.append('duplicate manifest path')
    for item in repo['downloaded']:
        if not re.fullmatch('[0-9a-f]{40}', item['blobSha']): errors.append('invalid blob SHA')
results = json.loads((ROOT/'experiments/phase-0/results.json').read_text())
if results['assertions'] != 25: errors.append('unexpected source probe assertion count')
if not all(c['result'] == 'pass' for c in results['checks']): errors.append('failed source probe')
for path in sorted(ROOT.rglob('*.json')):
    json.loads(path.read_text())
print(json.dumps({'kind':'phase-0-document-check', 'markdownFiles':len(markdown),
                  'localLinksChecked':links, 'requiredFiles':len(required),
                  'errors':errors}, ensure_ascii=False, indent=2))
sys.exit(bool(errors))
