// Hosted Admin report shapes shared by the Worker and the Admin page. They live in src/lib so the
// self-hosted Docker build, which excludes cloudflare/, can still type-check the page.
type Site={host:string;visitors:number;pageviews:number};
/** One period of PostHog counts. App counts cover only people who opted in to analytics. */
export type PeriodReport={
  sites:Site[];clicks:number;signups:number;activated:number;
  retained:number;eligible:number;failed:number;affected:number;retried:number|null;
  // Added with the Admin analytics review; optional so the page still renders an older Worker's report.
  pricing?:number;android?:number;selfHost?:number;storageConnected?:number;albums?:number;shares?:number;onboarded?:number;
  active?:number;errors?:number;errorAccounts?:number;
};
/** A marketing source's page views in the selected period and the one before it. */
export type AnalyticsSource={name:string;current:number;previous:number};
export type TrafficFailure={status:number|null;code:string|null;errorName:string;reason:string|null;keyLooksValid:boolean};
/** New households (signups), those whose first account uploaded within seven days, and accounts added to existing households. */
export type SignupCounts={signups:number;activated:number;members:number};
/** Database counts for every account, independent of analytics consent. weeks: new households per rolling week, oldest first. */
export type DatabaseActivity={current:SignupCounts;previous:SignupCounts;weeks:number[]};
export type AnalyticsReport={days:7|28;generated:number;
  /** Null when the database counts could not be read; the PostHog sections still show. */
  database:DatabaseActivity|null;connected:boolean;
  current?:PeriodReport;previous?:PeriodReport;sources?:AnalyticsSource[];failure?:TrafficFailure};
/** The plan and enforced managed-storage limit of an account's household. Quotas belong to households, not accounts. */
export type StorageHousehold={plan:string;managedBytes:number;limitBytes:number;recovering:boolean;
  /** Extra (gifted) space inside limitBytes. Optional so a page served before the Worker update still renders. */
  giftBytes?:number};
export type StorageUser={id:string;email:string;displayName:string|null;disabled:boolean;managedBytes:number;ownBytes:number;albumContributionBytes:number;files:number;
  // Added with the Admin storage review. Optional so a page served before the Worker update still renders.
  managedFiles?:number;ownFiles?:number;trashBytes?:number;lastUpload?:number|null;
  /** Null when the household was not resolved (the report resolves a bounded number of households). */
  household?:StorageHousehold|null};
export type StorageMedia={photoBytes:number;videoBytes:number;otherBytes:number};
export type StorageSummary={users:number;managedOnly:number;ownOnly:number;both:number;none:number;managedBytes:number;ownBytes:number;albumContributionBytes:number;files:number;
  disabled?:number;trashBytes?:number;media?:StorageMedia};
/** Plans of the households behind the listed accounts, largest accounts first, up to the resolution limit. */
export type StorageHouseholds={resolved:number;total:number;plans:{plan:string;households:number}[];nearLimit:number;recovering:number};
/** One recorded day (UTC) of totals across every hosted account. */
export type StorageSnapshot={day:string;managedBytes:number;ownBytes:number;files:number;users:number};
type ByoProviderUsage={provider:string;connections:number;accounts:number;files:number;bytes:number};
export type StorageReport={summary:StorageSummary;users:StorageUser[];byoByProvider:ByoProviderUsage[];
  households?:StorageHouseholds;trend?:StorageSnapshot[];generated?:number};
