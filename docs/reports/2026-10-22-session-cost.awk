BEGIN{
  split("claude-opus-5-5:4:20:5:0.2 claude-haiku-5-5:0.1:0.5:0.125:0.01 claude-sonnet-5-5:2:10:2.5:0.1 gemini-3.8-flash-n:0.3:2.5:0.3:0.075", P," ");
  for(i in P){n=split(P[i],a,":"); pi[a[1]]=a[2];po[a[1]]=a[3];pw[a[1]]=a[4];pc[a[1]]=a[5]}
}
{
  model=$3; role=$2; tk=$5/1e6; cw=$6/1e6; cr=$7/1e6; ot=$8/1e6;
  cost = tk*pi[model] + ot*po[model] + cw*pw[model] + cr*pc[model];
  key=role SUBSEP model;
  c[key]++; calls[key]+=$4; tin[key]+=$5; tcw[key]+=$6; tcr[key]+=$7; tout[key]+=$8; tcost[key]+=cost;
  total+=cost; tcalls+=$4; nin+=$5; ncw+=$6; ncr+=$7; not_+=$8;
}
END{
  printf "%-18s %-19s %3s %6s %11s %11s %11s %11s %8s\n","role","model","n","calls","in_M","cw_M","cr_M","out_M","cost_$";
  for(k in c) printf "%-18s %-19s %3d %6d %11.2f %11.2f %11.2f %11.2f %8.2f\n", substr(k,1,index(k,SUBSEP)-1), substr(k,index(k,SUBSEP)+1), c[k], calls[k], tin[k]/1e6, tcw[k]/1e6, tcr[k]/1e6, tout[k]/1e6, tcost[k];
  printf "%-18s %-19s %3d %6d %11.2f %11.2f %11.2f %11.2f %8.2f\n","TOTAL","",29,tcalls,nin/1e6,ncw/1e6,ncr/1e6,not_/1e6,total;
}
