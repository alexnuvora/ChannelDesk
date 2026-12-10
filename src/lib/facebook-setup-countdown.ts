export function remainingSetupSeconds(retryAt:string|null,serverOffsetMs:number,nowMs:number){
 if(!retryAt)return 0;
 const deadline=Date.parse(retryAt);
 if(!Number.isFinite(deadline)||!Number.isFinite(serverOffsetMs)||!Number.isFinite(nowMs))return 0;
 return Math.max(0,Math.ceil((deadline-nowMs-serverOffsetMs)/1000));
}
export function formatSetupCountdown(seconds:number){
 const value=Math.max(0,Math.floor(seconds));
 return String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
}
