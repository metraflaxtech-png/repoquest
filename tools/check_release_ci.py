#!/usr/bin/env python3
"""Check an exact main push and version-tag push before releasing RepoQuest."""
import argparse
import json
import re
import sys
from urllib.request import Request, urlopen


REPO = 'metraflaxtech-png/repoquest'
BASE = 'https://api.github.com/repos/' + REPO + '/actions/runs/'
COMMON = ('Set up job', 'Python tests and offline CLI integration', 'JavaScript and scanner parity tests')
REQUIRED = {
    'Test (ubuntu-24.04, Python 3.9)': COMMON,
    'Test (ubuntu-latest, Python 3.13)': COMMON + ('Play a generated world offline in Chrome', 'Play the staged Pages demo in Chrome'),
    'Test (windows-latest, Python 3.13)': COMMON,
    'Test (macos-15-intel, Python 3.13)': COMMON,
}


def verify(run, jobs, sha, ref):
    expected = dict(name='CI', path='.github/workflows/ci.yml', head_sha=sha,
                    head_branch=ref, event='push', status='completed', conclusion='success')
    if any(run.get(key) != value for key, value in expected.items()):
        raise ValueError(f'{ref}: not a successful CI run for the exact push at {sha}.')
    attempt = run.get('run_attempt')
    if type(attempt) is not int or attempt < 1:
        raise ValueError(f'{ref}: missing run attempt.')
    names = [job.get('name') for job in jobs]
    if len(names) != len(set(names)) or set(names) != set(REQUIRED):
        raise ValueError(f'{ref}: missing, duplicate or unexpected matrix jobs: {names}.')
    receipt = []
    for job in jobs:
        name = job['name']
        job_attempt = job.get('run_attempt')
        if (job.get('run_id') != run.get('id') or job.get('head_sha') != sha or
                type(job_attempt) is not int or not 1 <= job_attempt <= attempt or
                job.get('status') != 'completed' or job.get('conclusion') != 'success' or
                not job.get('runner_id')):
            raise ValueError(f'{ref}: {name} did not finish successfully on a real runner for this run and SHA.')
        steps = {s['name']: s for s in job.get('steps') or []}
        if any(steps.get(step, {}).get('status') != 'completed' or
               steps.get(step, {}).get('conclusion') != 'success' for step in REQUIRED[name]):
            raise ValueError(f'{ref}: {name} did not run every required test step.')
        receipt.append({'job': job['id'], 'name': name, 'attempt': job_attempt})
    # A failed-jobs-only rerun can retain successful jobs from an earlier
    # attempt. The latest job list must nevertheless include the current one.
    if max(j['attempt'] for j in receipt) != attempt:
        raise ValueError(f'{ref}: jobs are from a stale run attempt.')
    return sorted(receipt, key=lambda j: j['name'])


def request(url):
    # Public, read-only workflow receipts; no token, secret or workflow access.
    req = Request(url, headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'repoquest-release-check'})
    with urlopen(req, timeout=20) as response:
        return json.load(response)


def check(run_id, sha, ref):
    url = BASE + str(run_id)
    run = request(url)
    jobs = request(url + '/jobs?filter=latest&per_page=100')
    if jobs.get('total_count') != len(jobs.get('jobs', [])):
        raise ValueError(f'{ref}: incomplete job list.')
    receipt = verify(run, jobs['jobs'], sha, ref)
    # A rerun could start while the job list was being read; reject that race.
    after = request(url)
    if any(after.get(key) != run.get(key) for key in ('run_attempt', 'status', 'conclusion', 'updated_at')):
        raise ValueError(f'{ref}: CI changed while checking; read the new run when it completes.')
    return {'ref': ref, 'sha': sha, 'run': run_id, 'url': run['html_url'], 'jobs': receipt}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sha', required=True)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--main-run', type=int, required=True)
    parser.add_argument('--tag-run', type=int, required=True)
    args = parser.parse_args()
    if (not re.fullmatch(r'[0-9a-f]{40}', args.sha) or not re.fullmatch(r'v\d+\.\d+\.\d+', args.tag) or
            min(args.main_run, args.tag_run) < 1 or args.main_run == args.tag_run):
        parser.error('provide a 40-character commit, semver tag, and two distinct CI run IDs')
    try:
        receipts = [check(args.main_run, args.sha, 'main'), check(args.tag_run, args.sha, args.tag)]
    except (ValueError, OSError, KeyError, TypeError) as exc:
        parser.exit(1, 'Release check: ' + str(exc) + '\n')
    print(json.dumps(receipts, indent=2))


if __name__ == '__main__':
    main()
