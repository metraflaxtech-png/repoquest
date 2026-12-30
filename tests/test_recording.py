"""Checks for the actual site intro and release-film verification."""
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('rq_intro', ROOT/'media/recording/capture_intro.py')
intro = importlib.util.module_from_spec(spec)
spec.loader.exec_module(intro)


class RecordingTests(unittest.TestCase):
    def setUp(self):
        self.files = [{'path': f'lib/{n}.py', 'imports': ['lib/1.py'] if not n else []} for n in range(5)]
        self.world = {'files': self.files}
        self.prompt = 'Which file does this one import on the map?'
        self.options = [x['path'] for x in self.files[1:]]

    def answer(self, opts):
        return intro.answer_for(self.world, 'lib/0.py', self.prompt, opts)

    def test_intro_follows_real_actions_and_lasts_eight_seconds(self):
        self.assertEqual(list(intro.PHASES), ['preview', 'paste', 'world', 'walk', 'keeper', 'fight', 'victory'])
        self.assertEqual(intro.PHASES['preview'], intro.FPS)
        self.assertEqual(sum(intro.PHASES.values()), 8 * intro.FPS)

    def test_one_of_four_real_same_repo_answers(self):
        self.assertEqual(self.answer(self.options), ('imports', 'lib/1.py'))
        for opts in [self.options[:3], self.options[:3] + [self.options[0]], self.options[:3] + ['absent.py']]:
            with self.subTest(opts=opts), self.assertRaises(ValueError):
                self.answer(opts)

    def test_ambiguous_question_is_not_recorded(self):
        self.files[0]['imports'].append('lib/2.py')
        with self.assertRaisesRegex(ValueError, 'exactly one'):
            self.answer(self.options)
