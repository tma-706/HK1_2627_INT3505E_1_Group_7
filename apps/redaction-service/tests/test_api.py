import base64
import io
import os
import unittest
from fastapi.testclient import TestClient
from PIL import Image
from redaction_service.api import create_app

class FakePipeline:
    def process(self,image):
        return image,{'documents':[{'id':'one','full_text':'PRIVATE OCR'}],'blocking_reasons':[],
                      'review_reasons':[],'publication_status':'needs_review'}

class ApiTests(unittest.TestCase):
    def test_image_api_auth_validation_and_private_internal_result(self):
        os.environ['LF_INTERNAL_SERVICE_TOKEN']='test-internal-token-'+'x'*40
        image=io.BytesIO();Image.new('RGB',(100,100),'black').save(image,'PNG')
        headers={'Authorization':'Bearer '+os.environ['LF_INTERNAL_SERVICE_TOKEN']}
        with TestClient(create_app(FakePipeline)) as client:
            self.assertEqual(client.post('/v1/analyses',content=image.getvalue()).status_code,401)
            self.assertEqual(client.post('/v1/analyses',content=b'not-an-image',headers=headers).status_code,422)
            response=client.post('/v1/analyses',content=image.getvalue(),headers=headers)
            self.assertEqual(response.status_code,200)
            result=response.json()
            self.assertEqual(result['metadata']['publication_status'],'needs_review')
            self.assertEqual(Image.open(io.BytesIO(base64.b64decode(result['redactedImageBase64']))).size,(100,100))

    def test_model_failures_do_not_leak_raw_ocr_or_errors(self):
        class Broken:
            def process(self,image):raise RuntimeError('PRIVATE OCR AND PATHS')
        os.environ['LF_INTERNAL_SERVICE_TOKEN']='test-internal-token-'+'x'*40
        image=io.BytesIO();Image.new('RGB',(100,100)).save(image,'PNG')
        with TestClient(create_app(Broken)) as client:
            response=client.post('/v1/analyses',content=image.getvalue(),headers={'Authorization':'Bearer '+os.environ['LF_INTERNAL_SERVICE_TOKEN']})
            self.assertEqual(response.status_code,503)
            self.assertNotIn('PRIVATE',response.text)

if __name__=='__main__':unittest.main()
