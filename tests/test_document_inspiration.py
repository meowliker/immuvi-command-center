import copy
import hashlib
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock, patch

from tools import classify_worker as worker
from tests.test_reddit_text_inspiration import RedditTextTests

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('document_classifier', ROOT / 'team-skill/fb_ad_classifier.py')
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)
URL = 'https://docs.google.com/document/d/test_document/edit?usp=sharing'
BODY = 'Example written ad script\nA complete hook, benefit and proposed call to action.'


class DocumentTests(unittest.TestCase):
    def setUp(self):
        self.evidence = dict(source_url=URL, document_id='test_document', title='Example written ad script',
                             body=BODY, body_sha256=hashlib.sha256(BODY.encode()).hexdigest(),
                             retrieved_at='2026-11-18T00:00:00Z', retrieval_method='google_docs_export')
        self.data = dict(sourceUrl=URL, textEvidence=self.evidence, bodyCopy=BODY,
                         mediaKind='text', adType='Text', productionStyle='Written Script',
                         voiceOver='No voice over', duration_seconds=None,
                         captionTimeline=[], voiceOverTimeline=[], captionTranscript='')

    def test_document_text_passes_without_fabricated_media(self):
        self.assertEqual(worker.verify_text_evidence(self.data, URL), '')
        contract = worker.document_source_contract({'url': URL})
        self.assertIn('No Brief retains priority', contract)
        self.assertIn('Queue state remains worker-owned', contract)

    def test_identity_body_and_method_fail_closed(self):
        for field, value in [('document_id', 'other'), ('body_sha256', '0'*64),
                             ('body', BODY+'changed'), ('retrieval_method', 'guessed'),
                             ('source_url', URL+'changed')]:
            data = copy.deepcopy(self.data)
            data['textEvidence'][field] = value
            self.assertTrue(worker.verify_text_evidence(data, URL))

    def test_spoofed_hosts_and_other_sources_are_not_documents(self):
        for url in [URL.replace('docs.google.com', 'docs.google.com.evil.test'),
                    URL.replace('https:', 'http:'), URL.replace('docs.google.com', 'user@docs.google.com'),
                    'https://docs.google.com/spreadsheets/d/test/edit',
                    'https://drive.google.com/file/d/test/view', 'https://example.test/ad.mp4']:
            self.assertEqual(worker.document_source_contract({'url': url}), '')

    def test_export_normalizes_text_and_preserves_exact_source_and_tab(self):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.headers = {'Content-Type': 'text/plain; charset=utf-8'}
        response.iter_content.return_value = [('\ufeff'+BODY.replace('\n', '\r\n')).encode()]
        with patch('requests.get', return_value=response) as get:
            evidence = helper.fetch_google_document_text(URL+'&tab=t.example')
        self.assertEqual(evidence['body'], BODY)
        self.assertEqual(evidence['source_url'], URL+'&tab=t.example')
        self.assertEqual(get.call_args.kwargs['params'], {'format': 'txt', 'tab': 't.example'})
        self.assertEqual(evidence['body_sha256'], self.evidence['body_sha256'])

    def test_export_rejects_login_html_empty_and_oversized_text(self):
        for content_type, chunks in [('text/html', [b'<html>Sign in</html>']),
                                     ('text/plain', [b'']), ('text/plain', [b'x'*2_000_001]),
                                     ('text/plain', [b'<html>'+b'x'*100])]:
            response = Mock()
            response.__enter__ = Mock(return_value=response)
            response.__exit__ = Mock(return_value=False)
            response.headers = {'Content-Type': content_type}
            response.iter_content.return_value = chunks
            with patch('requests.get', return_value=response), self.assertRaises(ValueError):
                helper.fetch_google_document_text(URL)

    def test_full_verifier_preserves_brief_requirement_and_product_scope(self):
        fixture = RedditTextTests()
        fixture.setUp()
        fixture.evidence = self.evidence
        fixture.data.update(self.data)
        fixture.result.update(source_url=URL, metadata={'text_evidence': self.evidence})
        fixture.worker.sb.select.side_effect = lambda table, _: (
            [{'id': 'Q-test', 'url': URL, 'data': copy.deepcopy(fixture.data)}]
            if table == 'inspirations' else [copy.deepcopy(fixture.result)])
        self.assertTrue(fixture.verify()[0])
        self.assertFalse(fixture.verify(False)[0])
        fixture.data['_clickupDocPageUrl'] = 'https://app.clickup.com/docs/doc/page'
        fixture.data['nextAdScripts'] = [{'script_breakdown': [{'time': 'Proposed beat 1'}]} for _ in range(3)]
        self.assertTrue(fixture.verify(False)[0])
        fixture.worker._verify_clickup_brief_page.assert_called_once()
        fixture.worker.sb.update.assert_not_called()


if __name__ == '__main__':
    unittest.main()
