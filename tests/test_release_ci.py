"""Release CI receipts must prove every OS ran on the exact push."""
import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location('check_release_ci', Path(__file__).resolve().parents[1] / 'tools/check_release_ci.py')
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)


class ReleaseCITests(unittest.TestCase):
    SHA = 'a' * 40

    def receipt(self):
        run = dict(id=123, name='CI', path='.github/workflows/ci.yml', head_sha=self.SHA,
                   head_branch='v1.3.0', event='push', status='completed', conclusion='success', run_attempt=2)
        jobs = []
        for name, expected in check.REQUIRED.items():
            steps = [dict(name=step, status='completed', conclusion='success') for step in expected]
            jobs.append(dict(name=name, id=1000 + len(jobs), runner_id=10, run_id=123, run_attempt=2,
                             head_sha=self.SHA, status='completed', conclusion='success', steps=steps))
        return run, jobs

    def verify(self, run, jobs):
        return check.verify(run, jobs, self.SHA, 'v1.3.0')

    def test_verified_latest_attempt(self):
        run, jobs = self.receipt()
        self.assertEqual(len(self.verify(run, jobs)), 4)

    def test_rerun_failed_jobs_can_retain_genuine_prior_successes(self):
        run, jobs = self.receipt()
        for job in jobs[:-1]:
            job['run_attempt'] = 1
        self.assertEqual(len(self.verify(run, jobs)), 4)

    def test_reject_wrong_ref_commit_event_workflow_or_overall_conclusion(self):
        for key, value in [('head_branch', 'main'), ('head_sha', 'b' * 40), ('event', 'pull_request'),
                           ('path', '.github/workflows/pages.yml'), ('conclusion', 'cancelled')]:
            with self.subTest(key=key):
                run, jobs = self.receipt()
                run[key] = value
                with self.assertRaises(ValueError):
                    self.verify(run, jobs)

    def test_reject_missing_os_stale_attempt_unassigned_runner_and_skipped_test(self):
        for change in ('missing', 'duplicate', 'stale', 'unassigned', 'skipped', 'no-steps', 'queued', 'wrong-run', 'wrong-sha'):
            with self.subTest(change=change):
                run, jobs = self.receipt()
                if change == 'missing': jobs.pop()
                elif change == 'duplicate': jobs[-1] = jobs[0]
                elif change == 'stale':
                    for job in jobs: job['run_attempt'] = 1
                elif change == 'unassigned': jobs[-1]['runner_id'] = 0
                elif change == 'skipped': jobs[-1]['steps'][0]['conclusion'] = 'skipped'
                elif change == 'no-steps': jobs[-1]['steps'] = None
                elif change == 'queued': jobs[-1]['status'] = 'queued'
                elif change == 'wrong-run': jobs[-1]['run_id'] = 12
                elif change == 'wrong-sha': jobs[-1]['head_sha'] = 'b' * 40
                with self.assertRaises(ValueError):
                    self.verify(run, jobs)


if __name__ == '__main__':
    unittest.main()
