// Shapes of the hosted superadmin Configuration API. Payments, services and inUse are optional so the page
// still renders an older Worker's response, which carries entries only.
export type ConfigEntry={name:string;kind:'flag'|'variable';value:boolean|string;description:string;updated_at:number;
  /** Whether a feature reads this setting; settings nothing reads are kept but labelled. */
  inUse?:boolean};
export type PaymentsHousehold={kind:'none'}|{kind:'all'}|{kind:'household';id:string;name:string|null;email:string|null};
export type PaymentsStatus={environment:string|null;rolloutAvailable:boolean;liveReady:boolean;liveCheckout:boolean;
  household:PaymentsHousehold;checkout:{testHousehold:string|null;everyone:string|null}};
export type ServiceStatus={id:string;label:string;detail:string;configured:boolean};
export type ConfigResponse={entries:ConfigEntry[];payments?:PaymentsStatus;services?:ServiceStatus[]};
/** A household's managed space as Admin → Storage edits it: the plan's base plus the extra (gifted) space. */
export type SpaceAccount={accountId:string;email:string;householdId:string;householdName:string;baseBytes:number;giftBytes:number;limitBytes:number;usedBytes?:number;
  lastChange?:{previousBytes:number;bytes:number;note:string|null;changed:number}|null};
export type GiftSummary={householdId:string;householdName:string;email:string|null;giftBytes:number;baseBytes:number;limitBytes:number;updated:number};
/** The live Paddle rollout settings, read by the Worker's checkout code and owned by the Payments panel. */
export const liveCheckoutSetting='PADDLE_LIVE_CHECKOUT',liveScopeSetting='PADDLE_LIVE_TEST_HOUSEHOLD';
export const paymentSettings=[liveCheckoutSetting,liveScopeSetting];
