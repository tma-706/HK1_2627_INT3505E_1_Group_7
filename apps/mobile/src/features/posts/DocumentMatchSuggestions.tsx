import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, colors } from '../../shared/ui/MobileUI';
import { postDraftApi } from './found-post-api';
const fields: Record<string,string> = {holderName:'họ tên',schoolName:'trường',classCode:'lớp',birthYear:'năm sinh',dateOfBirth:'ngày sinh',academicYear:'niên khóa',documentNumber:'mã số',issuer:'nơi cấp'};
type Result = Awaited<ReturnType<ReturnType<typeof postDraftApi>['matchSuggestions']>>;
export default function DocumentMatchSuggestions({token,postId,onOpen}:{token:string;postId:string;onOpen:(id:string)=>void}) {
  const [result,setResult]=useState<Result>(),[error,setError]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const request=new AbortController(); let timer:ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const value=await postDraftApi(token,request.signal).matchSuggestions(postId);
        if(request.signal.aborted)return;
        setResult(value);setError(false);
        if(value.state==='processing')timer=setTimeout(refresh,3000);
      }catch{if(!request.signal.aborted)setError(true);}
    }
    void refresh(); return()=>{request.abort();clearTimeout(timer);};
  },[token,postId,attempt]);
  const messages={disabled:'Gợi ý cho loại đồ này chưa được bật.',processing:'Đang tìm bài nhặt phù hợp…',failed:'Chưa xử lý được đối sánh. Hãy liên hệ nhóm vận hành.',
    insufficientData:'Chưa có đủ tên hoặc mã giấy tờ để đối sánh.',ready:'Các ứng viên để bạn tự kiểm tra; điểm không phải xác suất đúng chủ.'};
  return <View style={{gap:10,padding:14,backgroundColor:colors.surface,borderRadius:12}}>
    <Text style={{fontWeight:'700'}}>Gợi ý bài nhặt</Text>
    <Text>{error?'Chưa tải được gợi ý.':result?messages[result.state]:'Đang tải gợi ý…'}</Text>
    {result?.state==='ready' && !result.items.length && <Text>Chưa tìm thấy ứng viên phù hợp.</Text>}
    {result?.items.map(item=><View key={item.postId} style={{gap:4}}>
      <Text>{item.title}</Text><Text>Điểm {item.score.toFixed(1)}/100 · Bằng chứng {{weak:'yếu',moderate:'vừa',strong:'mạnh'}[item.evidenceLevel]}</Text>
      <Text>Trùng: {item.matchedFields.map(f=>fields[f]??f).join(', ')||'chưa đủ để khẳng định'}</Text>
      {!!item.conflictingFields.length && <Text>Khác: {item.conflictingFields.map(f=>fields[f]??f).join(', ')}</Text>}
      <Button title="Xem bài nhặt" onPress={()=>onOpen(item.postId)}/>
    </View>)}
    <Button title="Làm mới gợi ý" onPress={()=>setAttempt(n=>n+1)}/>
  </View>;
}
