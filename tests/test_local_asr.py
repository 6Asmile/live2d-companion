"""No microphone, model downloads or network required."""
from io import BytesIO
from pathlib import Path
import sys
from unittest import TestCase
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import local_asr as asr


class LocalSpeech(TestCase):
    def setUp(self):
        self.h = Mock()
        self.h.api_allowed.return_value = True
        self.h.headers = {'Content-Length':'4', 'Content-Type':'audio/pcm', 'X-Studio-Voice':'local'}
        self.h.rfile = BytesIO(b'\x00\x80\xff\x7f')
        self.h.api_json.side_effect = lambda data, status=200: (status, data)

    def test_headers_before_audio(self):
        for key, value, status in [
            ('Sec-Fetch-Site', 'cross-site', 403), ('Sec-Fetch-Site', 'same-site', 403),
            ('X-Studio-Voice', 'confirmed', 403), ('Content-Type','audio/webm',415),
            ('Transfer-Encoding', 'chunked', 415), ('Content-Length','3',413),
            ('Content-Length','not numeric',413), ('Content-Length',str(asr.LIMIT+2),413)
        ]:
            with patch.dict(self.h.headers, {key:value}):
                self.assertEqual(asr.handle_local_asr(self.h)[0],status)
        self.h.api_allowed.return_value = False
        self.assertEqual(asr.handle_local_asr(self.h)[0],403)
        self.assertEqual(self.h.rfile.tell(),0)

    @patch.object(asr, 'decode', return_value='听写结果')
    def test_no_fallback(self, decode):
        with patch.object(asr,'local_status',return_value=dict(ready=False,message='模型未安装')):
            self.assertEqual(asr.handle_local_asr(self.h), (503,{'error':'模型未安装'}))
            decode.assert_not_called()
        with patch.object(asr,'local_status',return_value=dict(ready=True)):
            self.assertEqual(asr.handle_local_asr(self.h),(200,{'text':'听写结果'}))
            decode.assert_called_once_with(b'\x00\x80\xff\x7f')
            self.assertEqual(asr.handle_local_asr(self.h)[0],400)

    @patch.object(asr,'local_status',return_value=dict(ready=True))
    @patch.object(asr,'decode',side_effect=ValueError('private path'))
    def test_slot_is_released_after_error(self, *_):
        response = asr.handle_local_asr(self.h)
        self.assertEqual(response[0],503)
        self.assertNotIn('private', str(response))
        self.h.rfile.seek(0)
        with asr._lock:
            self.assertEqual(asr.handle_local_asr(self.h)[0],409)
