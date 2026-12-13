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

    def test_multiple_images_and_cards_never_join_name_from_one_with_birth_from_another(self):
        documents = [
            {'id':'image-a:document_1','imageId':'image-a','full_text':'Họ tên: Nguyễn Văn An\nNăm sinh: 2000'},
            {'id':'image-a:document_2','imageId':'image-a','full_text':'Họ tên: Lê Thị Chi\nNăm sinh: 2001'},
            {'id':'image-b:document_1','imageId':'image-b','full_text':'Họ tên: Trần Hải Bình\nNăm sinh: 2002'}]
        built=build_profiles('student_card',description='Họ tên: Nguyễn Văn An; Họ tên: Lê Thị Chi; Năm sinh: 2001',documents=documents)
        self.assertEqual(len(built),3)
        self.assertEqual(len({p['documentId'] for p in built}),3)
        found={'postId':'found','type':'found','categoryId':'student_card','profiles':built}
        query={'postId':'lost','type':'lost','categoryId':'student_card','profiles':[profile(holderName='Nguyễn Văn An',birthYear='2001')]}
        self.assertEqual(rank(query,[found]),[])
        query['profiles']=[profile(holderName='Trần Hải Bình',birthYear='2002')]
        self.assertEqual(rank(query,[found])[0]['evidenceLevel'],'moderate')
        self.assertEqual(rank(found,[query])[0]['score'],100)

    def test_ambiguous_caption_without_ocr_does_not_create_a_hybrid_identity(self):
        self.assertEqual(build_profiles('student_card',description='Họ tên: Nguyễn Văn An\nHọ tên: Lê Thị Chi\nNăm sinh: 2001'),[])

    def test_shared_name_on_two_cards_does_not_copy_global_fields_to_both(self):
        built=build_profiles('student_card',details={'holderName':'Nguyễn Văn An','classCode':'IT2'},documents=[
            {'id':'front-a','full_text':'Họ tên: Nguyễn Văn An\nMSSV: 11111111'},
            {'id':'front-b','full_text':'Họ tên: Nguyễn Văn An\nMSSV: 22222222'}])
        for entry in built[:2]:
            self.assertNotIn('classCode',entry['fields'])

    def test_explicit_details_about_one_owner_do_not_penalize_another_card(self):
        built=build_profiles('student_card',details={'holderName':'Nguyễn Văn An','classCode':'IT2'},documents=[
            {'id':'one','full_text':'Họ tên: Nguyễn Văn An\nLớp: IT2'},
            {'id':'two','full_text':'Họ tên: Lê Thị Chi\nLớp: IT3'}])
        self.assertEqual(built[1]['inputConflicts'],[])
        self.assertEqual(compare(profile(holderName='Lê Thị Chi',classCode='IT3'),built[1])['evidenceLevel'],'moderate')

    def test_bilingual_labels_and_trailing_gender_do_not_pollute_values(self):
        got,_=extract('Họ tên/Full name: TRẦN MINH ANH\nNgày sinh/Date of Birth: 07/11/2006 Giới tính: Nữ\nKhoa: Công nghệ thông tin\nKhóa: QH-2024-I/CQ')
        self.assertEqual(got['holderName'],'TRẦN MINH ANH')
        self.assertEqual(got['birthYear'],'2006')
        self.assertEqual(got['academicYear'],'QH-2024-I/CQ')

    def test_conflicting_ocr_variants_do_not_fill_one_person_with_another_date(self):
        built=build_profiles('student_card',documents=[{'id':'one','full_text':'Họ tên: Nguyễn Văn An',
            'latin_full_text':'Họ tên: Lê Thị Chi\nNgày sinh: 01/02/2001'}])
        self.assertNotIn('dateOfBirth',built[0]['fields'])
        self.assertTrue(built[0]['uncertain'])

    def test_mixed_card_types_are_compared_using_each_card_category(self):
        built=build_profiles('student_card',documents=[
            {'id':'student','full_text':'THẺ SINH VIÊN\nHọ tên: Nguyễn Văn An'},
            {'id':'license','full_text':'GIẤY PHÉP LÁI XE\nHọ tên: Lê Thị Chi'}])
        found={'postId':'found','type':'found','categoryId':'student_card','profiles':built}
        lost={'postId':'lost','type':'lost','categoryId':'student_card','profiles':[profile(holderName='Lê Thị Chi')]}
        self.assertEqual(rank(lost,[found]),[])
        lost['categoryId']='driving_license'
        self.assertEqual(len(rank(lost,[found])),1)

    def test_more_than_thirty_cards_are_not_silently_dropped(self):
        built=build_profiles('student_card',documents=[{'id':str(i),'full_text':f'Họ tên: Person Number {i}'} for i in range(35)])
        self.assertEqual(len(built),35)
        self.assertEqual(built[-1]['documentId'],'34')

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
