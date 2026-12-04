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
            'docs/validation/phase-0-report.md', 'docs/validation/requirements-matrix.md',
            'docs/specs/history-restoration.md', 'docs/validation/design-review.md',
            'docs/validation/phase-1-handoff.md', 'docs/validation/fixtures/README.md']
required += ['docs/specs/' + n + '.md' for n in
             ['runtime', 'determinism', 'time-model', 'state-machine', 'events',
              'scene-graph', 'animation', 'camera', 'renderer', 'project-format',
              'speaker-notes', 'session', 'editor', 'authoring', 'security', 'export']]
for name in required:
    if not (ROOT / name).is_file(): errors.append(f'missing: {name}')
def owned(path):
    return not any(part in {'node_modules', 'dist', '.git'} for part in path.relative_to(ROOT).parts)
markdown = sorted(p for p in ROOT.rglob('*.md') if owned(p))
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
for path in sorted(p for p in ROOT.rglob('*.json') if owned(p)):
    json.loads(path.read_text())
# Current contracts are distinct from the preserved initial report and source findings.
historical = {'docs/validation/phase-0-report-initial.md'}
research_facts = {'docs/research/simpludify.md', 'docs/research/scenistry.md'}
for path in markdown:
    rel = path.relative_to(ROOT).as_posix()
    if rel in historical or rel in research_facts:
        continue
    value = path.read_text()
    for obsolete in [r'additive合成.*初期非採用', r'additive後送り',
                     r'session scope animationも保存位相に戻す',
                     r'全仕様は.*推奨案', r'すべてのADRは.*Proposed',
                     r'readPublicが既定', r'MIT.*推奨しています',
                     r'公開licenseとnotice方針の確定']:
        if re.search(obsolete, value): errors.append(f'obsolete contract: {rel}: {obsolete}')
adrs = sorted((ROOT/'docs/decisions').glob('[0-9][0-9][0-9]-*.md'))
if len(adrs) != 8: errors.append('expected eight ADRs')
for adr in adrs:
    if 'Status: Accepted' not in adr.read_text(): errors.append(f'ADR not accepted: {adr.name}')
animation = (ROOT/'docs/specs/animation.md').read_text()
for scope, default in [('Session','continue'),('State','restore'),('Object','restore'),('Manual','restore')]:
    if not re.search(r'\|' + scope + r'\|[^\n]+\|' + default + r'\|', animation):
        errors.append(f'animation default mismatch: {scope}')
fixture_paths = sorted((ROOT/'docs/validation/fixtures').glob('*.json'))
fixture_ids = []
for path in fixture_paths:
    f = json.loads(path.read_text())
    if f.get('fixtureVersion') != 1: errors.append(f'fixture version: {path.name}')
    fixture_ids += [c['id'] for c in f['cases']]
if len(fixture_paths) != 5 or len(fixture_ids) != len(set(fixture_ids)):
    errors.append('fixture groups or unique IDs mismatch')
if list(ROOT.glob('LICENSE*')): errors.append('project LICENSE must remain uncreated')
# Deferred work must not reappear in command examples or phase acceptance.
authoring = (ROOT/'docs/specs/authoring.md').read_text()
if re.search(r'^simpresentary (?:export|bundle) ', authoring, re.M):
    errors.append('deferred export command is still normative')
roadmap = (ROOT/'docs/roadmap.md').read_text()
for line in roadmap.splitlines():
    if line.startswith('- ') and any(word in line for word in ['受け入れ:', '依存:']):
        if any(word in line for word in ['公開license', 'PDF', 'ZIP', 'npm公開', 'fresh consumer']):
            errors.append('deferred work appears in roadmap acceptance')
for p in ['history-restoration.md','animation.md','state-machine.md','time-model.md','events.md']:
    if not (ROOT/'docs/specs'/p).exists(): errors.append(f'missing contract: {p}')
print(json.dumps({'kind':'design-review-document-check', 'markdownFiles':len(markdown),
                  'localLinksChecked':links, 'requiredFiles':len(required), 'acceptedADRs':len(adrs),
                  'fixtureGroups':len(fixture_paths), 'fixtureCases':len(fixture_ids),
                  'historicalFilesExcludedFromCurrentPolicyScan':sorted(historical | research_facts),
                  'errors':errors}, ensure_ascii=False, indent=2))
sys.exit(bool(errors))
