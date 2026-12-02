import {NextRequest} from "next/server";
import {zokivoMemberLab,applyRenew,noCache,authError} from "@/lib/mother-auth";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(req:NextRequest){
 try{
  const result=await zokivoMemberLab(req);
  if(!result.active)return applyRenew(noCache({active:false},403),req,result.renew);
  const minutes=Number(req.nextUrl.searchParams.get("minutes")||"30"),topics=Number(req.nextUrl.searchParams.get("topics")||"3");
  if(!Number.isInteger(minutes)||minutes<15||minutes>120||!Number.isInteger(topics)||topics<1||topics>8||minutes<topics*5)return applyRenew(noCache({active:true,error:"Choose 15–120 minutes and 1–8 topics, with at least 5 minutes per topic."},400),req,result.renew);
  const recap=Math.max(3,Math.floor(minutes/6)),work=minutes-recap;
  const plan=Array.from({length:topics},(_,i)=>({topic:i+1,minutes:Math.floor(work/topics)+(i<work%topics?1:0),activity:i%2===0?"Active recall and practice":"Explain the topic and check mistakes"}));
  return applyRenew(noCache({active:true,plan,recap}),req,result.renew);
 }catch(e){return authError(e)}
}
