// Hosted Admin report shapes shared by the Worker and the Admin page. They live in src/lib so the
// self-hosted Docker build, which excludes cloudflare/, can still type-check the page.
type Site={host:string;visitors:number;pageviews:number};
type Source={name:string;visits:number};
export type PeriodReport={
  sites:Site[];sources:Source[];clicks:number;signups:number;activated:number;
  retained:number;eligible:number;failed:number;affected:number;retried:number|null;
};
export type StorageUser={id:string;email:string;displayName:string|null;disabled:boolean;managedBytes:number;ownBytes:number;albumContributionBytes:number;files:number};
export type StorageSummary={users:number;managedOnly:number;ownOnly:number;both:number;none:number;managedBytes:number;ownBytes:number;albumContributionBytes:number;files:number};
type ByoProviderUsage={provider:string;connections:number;accounts:number;files:number;bytes:number};
export type StorageReport={summary:StorageSummary;users:StorageUser[];byoByProvider:ByoProviderUsage[]};
