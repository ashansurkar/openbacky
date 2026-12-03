export const connectorProviders=[
  {id:'b2',name:'Backblaze B2',mark:'B2',class:'b2',copy:'Simple cloud storage with a bucket-scoped application key.'},
  {id:'aws',name:'Amazon S3',mark:'S3',class:'aws',copy:'Connect an existing bucket in your AWS account.'},
  {id:'s3',name:'S3-compatible',mark:'S3',class:'generic',copy:'Use another provider, or your own compatible server.'},
] as const;

export const connectorProviderName=(id:string)=>connectorProviders.find(provider=>provider.id===id)?.name??id;
