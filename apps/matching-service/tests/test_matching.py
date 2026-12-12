import os
import unittest
from fastapi.testclient import TestClient
from matching_service.profiles import build_profiles, extract
from matching_service.scoring import compare, rank
from matching_service.api import app

def profile(**fields):
    return {'fields': fields}

class MatchingTests(unittest.TestCase):
    def test_partial_lost_does_not_penalize_missing_birth_school(self):
        result = compare(profile(holderName='Nguyễn Văn An',classCode='IT2'),
                         profile(holderName='Nguyen Van An',classCode='IT2',birthYear='2004',schoolName='ĐHQG'))
        self.assertEqual(result['score'],100)
        self.assertEqual(result['evidenceLevel'],'moderate')
        self.assertNotIn('birthYear',result['conflictingFields'])

    def test_similar_names_never_become_confirmed_identity(self):
        result = compare(profile(holderName='Nguyễn Văn An'),profile(holderName='Nguyễn Văn Anh'))
        self.assertEqual(result['evidenceLevel'],'weak')

    def test_conflicting_verified_birth_or_id_rejects(self):
        for field,a,b in [('birthYear','2004','2005'),('documentNumber','12345678','12345679'),('classCode','IT2','IT3')]:
            self.assertIsNone(compare(profile(holderName='Nguyễn Văn An',**{field:a}),
                                      profile(holderName='Nguyễn Văn An',**{field:b})))

    def test_uncertain_ocr_conflict_only_weak_suggestion(self):
        left=profile(holderName='Nguyễn Văn An',classCode='IT2')
        right={**profile(holderName='Nguyen Van An',classCode='ITZ'),'uncertain':True}
        result=compare(left,right)
        self.assertEqual(result['evidenceLevel'],'weak')
        self.assertIn('classCode',result['conflictingFields'])

    def test_no_name_and_no_id_has_no_match(self):
        self.assertIsNone(compare(profile(classCode='IT2'),profile(classCode='IT2')))

    def test_extract_sentence_and_ocr_fields(self):
        got,_=extract('Tìm thẻ sinh viên của Nguyễn Văn An, lớp IT2')
        self.assertEqual(got['holderName'],'Nguyễn Văn An')
        self.assertEqual(got['classCode'],'IT2')
        got,_=extract('Họ và tên: NGUYỄN VĂN AN\nNgày sinh: 02/03/2004\nMSSV: 22010001')
        self.assertEqual(got['dateOfBirth'],'2004-03-02')
        self.assertEqual(got['birthYear'],'2004')
        self.assertEqual(got['documentNumber'],'22010001')

    def test_multicard_does_not_mix_person_and_class(self):
        got=build_profiles('student_card',details={'holderName':'Nguyễn Văn An','classCode':'IT2'}, documents=[
            {'id':'one','full_text':'Họ tên: Trần Văn Bình\nLớp: IT3'},
            {'id':'two','full_text':'Họ tên: Lê Thị Chi'}])
        self.assertEqual(got[0]['fields']['classCode'],'IT3')
        self.assertNotIn('classCode',got[1]['fields'])

    def test_rank_symmetric_and_category_restricted(self):
        lost={'postId':'lost','type':'lost','categoryId':'student_card','profiles':[profile(holderName='Nguyễn Văn An',classCode='IT2')]}
        found={**lost,'postId':'found','type':'found'}
        self.assertEqual(rank(lost,[found])[0]['score'],rank(found,[lost])[0]['score'])
        self.assertFalse(rank(lost,[{**found,'categoryId':'phone'}]))

    def test_api_requires_token_and_returns_private_profile_only_internally(self):
        os.environ['LF_INTERNAL_SERVICE_TOKEN']='test-internal-token-'+'x'*40
        with TestClient(app) as client:
            body={'categoryId':'student_card','documentDetails':{'holderName':'Nguyễn Văn An','classCode':'IT2'}}
            self.assertEqual(client.post('/v1/profiles',json=body).status_code,401)
            response=client.post('/v1/profiles',json=body,headers={'Authorization':'Bearer '+os.environ['LF_INTERNAL_SERVICE_TOKEN']})
            self.assertEqual(response.status_code,200)
            self.assertEqual(response.json()['state'],'ready')
            self.assertEqual(client.get('/ready').status_code,200)

if __name__=='__main__':
    unittest.main()
