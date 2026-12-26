<script lang="ts">
  import {writable} from 'svelte/store';
  import {setPageRefresh} from '$lib/page-refresh';
  import PullToRefresh from '$lib/PullToRefresh.svelte';
  import FileName from '$lib/FileName.svelte';
  import {clearGoogleCredentialState} from '$lib/google-sign-in';
  import GoogleSignIn from '$lib/GoogleSignIn.svelte';
  import {rememberSignInReturn,takeSignInReturn} from '$lib/sign-in-return';
  import PasskeySignIn from '$lib/PasskeySignIn.svelte';
  import ServerChoiceLink from '$lib/ServerChoiceLink.svelte';
  import {sha256Hex} from '$lib/sha256';
  import {randomUuid} from '$lib/diagnostic-id';
  import PasskeyPrompt from '$lib/PasskeyPrompt.svelte';
  import PasskeySettings from '$lib/PasskeySettings.svelte';
  import { onDestroy,onMount,tick,type Snippet } from 'svelte';
  import {initAnalytics,setAnalyticsUser,analyticsNavigation,trackAnalytics,analyticsChoice} from '$lib/analytics';
  import {backupAnalyticsSummary} from '$lib/analytics-backup';
  import {mountAnalyticsConsent} from '$lib/analytics-consent';
  import {signInHelpHref,supportEmail} from '$lib/feedback';
  import AnalyticsPrivacy from '$lib/AnalyticsPrivacy.svelte';
  import '$lib/analytics.css';
  import { App } from '@capacitor/app';
  import EmailCodeEntry from '$lib/EmailCodeEntry.svelte';
  import {emailSuggestion} from '$lib/email-typo';
  import {turnstileToken} from '$lib/turnstile';
  import {Dialog} from 'bits-ui';
  import { Capacitor } from '@capacitor/core';
  import { ArrowLeft, Folder, FolderOpen, House, Upload, Plus, Search, ArrowUpRight, Clock3, Link2, Share2, HardDrive, LogOut, X, Download, File as FileIcon, FileImage, FileVideo, FileText, Music2, ChevronRight, LayoutGrid, List, MoreHorizontal, Pencil, Trash2, FolderInput, Check, SquareDashed, SquareCheck, RefreshCw, ShieldCheck, Settings2, Menu, Copy, Users as UsersIcon, Eye, Bell, Info, Images, ImagePlus, Smartphone, CalendarDays, Play, Save, ChevronDown, Star, CreditCard, Activity as ActivityIcon, UserRound, KeyRound, Recycle, Cloud, TriangleAlert, RotateCcw } from '@lucide/svelte';
  import { api, allPages, bytes, date, hasAvatar, type Entry, type Connector, type User, resource, setSpace, trashEntry } from '$lib/api';
  import '$lib/animation/tokens.css';
  import '$lib/animation/animation.css';
  import '../app.css';
  import '../library.css';
  import '../transfers.css';
  import '../daylight.css';
  import '../selection.css';
  import '../memory-first.css';
  import '../shell.css';
  import '$lib/album-page.css';
  import Transfers from '$lib/Transfers.svelte';
  import AppNavigation from '$lib/AppNavigation.svelte';
  import {collectionUploads} from '$lib/upload-activity.svelte';
  import OfflineSnapshot from '$lib/OfflineSnapshot.svelte';
  import PwaStatus from '$lib/PwaStatus.svelte';
  import UpdateNotice from '$lib/UpdateNotice.svelte';
  import {serverRelease} from '$lib/server-release';
  import type {ServerRelease} from '$lib/release-updates';
  import {openDialogs} from '$lib/open-dialogs';
  import {saveSnapshot,readSnapshot,clearSnapshots} from '$lib/offline';
  import {setPreviewAccount} from '$lib/preview-cache';
  import Inbox from '$lib/Inbox.svelte';
  import AuthArt from '$lib/AuthArt.svelte';
  import LibrarySearch from '$lib/LibrarySearch.svelte';
  import ArchiveSearch from '$lib/ArchiveSearch.svelte';
  import {readSearchViewState,writeSearchViewState} from '$lib/search-view-state';
  let searchState=readSearchViewState(new URLSearchParams());
  let pageHeading:HTMLHeadingElement;
  import Tags from '$lib/Tags.svelte';
  import Recovery from '$lib/Recovery.svelte';
  import StudioPhotographer from '$lib/StudioPhotographer.svelte';
  let studioId='';
  import EventPage from '$lib/EventPage.svelte';
  import {eventRoute} from '$lib/event-links';
  let eventEntry:ReturnType<typeof eventRoute>=null;
  import PublicShare from '$lib/PublicShare.svelte';
  import AlbumLinkPage from '$lib/AlbumLinkPage.svelte';
  import B2StorageCost from '$lib/B2StorageCost.svelte';
  import Connectors from '$lib/Connectors.svelte';
  import Users from '$lib/Users.svelte';
  import PasswordForm from '$lib/PasswordForm.svelte';
  import AdminPasswordReset from '$lib/AdminPasswordReset.svelte';
  import ProfileForm from '$lib/ProfileForm.svelte';
  import AccountProfile from '$lib/AccountProfile.svelte';
  import AppLockSettings from '$lib/AppLockSettings.svelte';
  import Billing from '$lib/Billing.svelte';
  import ReceivedHub from '$lib/ReceivedHub.svelte';
  import ReceivedFile from '$lib/ReceivedFile.svelte';
  import SharedContext from '$lib/SharedContext.svelte';
  import type {ReceivedDetail} from '$lib/received';
  import Thumbnail from '$lib/Thumbnail.svelte';
  import MediaViewer from '$lib/MediaViewer.svelte';
  import OfflineBanner from '$lib/OfflineBanner.svelte';
  import {ElementSpring} from '$lib/animation';
  import ArchedHeader from '$lib/shell/ArchedHeader.svelte';
  import BottomBar from '$lib/shell/BottomBar.svelte';
  import BlobButton from '$lib/shell/BlobButton.svelte';
  import Sheet from '$lib/shell/Sheet.svelte';
  import YouPage from '$lib/shell/YouPage.svelte';
  import ToastStack from '$lib/shell/ToastStack.svelte';
  import {backupBack,backupOrigin,cleanupOrigin,readBackupOrigins,writeBackupOrigins,type CleanupOrigin,barTabs,isNativeHome,recentAddress,sharedAddress,sharedSideOf,shellTab,tabDirection,youSections,type BackupOrigin,type ShellTab} from '$lib/shell-routes';
  import {sidebarSections,type DestinationContext,type DestinationId,type SidebarEntry} from '$lib/shell-destinations';
  import ShellSidebar from '$lib/shell/ShellSidebar.svelte';
  import ShortcutsSheet from '$lib/ShortcutsSheet.svelte';
  import {shortcutReader} from '$lib/shortcuts';
  import {carriesFiles,dragDepth,dropDecision,pageUploadDestination,refusalNotice} from '$lib/drop-upload';
  import WhaleLoader from '$lib/WhaleLoader.svelte';
  import BusyRing from '$lib/BusyRing.svelte';
  import Albums from '$lib/Albums.svelte';
  import AlbumSeries from '$lib/AlbumSeries.svelte';
  import PhoneAlbum from '$lib/PhoneAlbum.svelte';
  import {readPhoneAlbumFolder} from '$lib/phone-albums';
  import FavouriteButton from '$lib/FavouriteButton.svelte';
  import MediaCard from '$lib/MediaCard.svelte';
  import OwnerAvatar from '$lib/OwnerAvatar.svelte';
  import BulkActionBar from '$lib/BulkActionBar.svelte';
  import SelectionActionBar from '$lib/SelectionActionBar.svelte';
  import SegmentedControl from '$lib/SegmentedControl.svelte';
  import TileActionSheet from '$lib/TileActionSheet.svelte';
  import CollectionControls from '$lib/CollectionControls.svelte';
  import SharedLinks from '$lib/SharedLinks.svelte';
  import {readSharedLinksViewState,writeSharedLinksViewState} from '$lib/shared-links-view-state';
  import {matchesFileType,supportsFileType,type FileTypeFilter} from '$lib/file-type-filter';
  import {addCollectionFilters} from '$lib/collection-query';
  import {readAlbumViewState,writeAlbumViewState} from '$lib/album-view-state';
  import {readLibraryMode,readLibraryViewState,writeLibraryViewState,type LibraryMode} from '$lib/library-view-state';
  import {isDocumentFile} from '$lib/document-files';
  import MediaMetadata from '$lib/MediaMetadata.svelte';
  import {groupEntries,mediaDate,photoCalendarTime,relativeTime,sortEntries,isDateSort,openDatePicker,type DateGroup,type DateGrouping,type MediaSort,type SortDirection} from '$lib/media-presentation';
  import GroupSelectionCheckbox from '$lib/GroupSelectionCheckbox.svelte';
  import MobileTimeline from '$lib/MobileTimeline.svelte';
  import {virtualGridThreshold,type GridNavigation} from '$lib/photo-grid-layout';
  import VirtualPhotoGrid from '$lib/VirtualPhotoGrid.svelte';
  import {seekMediaDate} from '$lib/media-date-navigation';
  import {knownMonths} from '$lib/date-grid';
  import {dragSelection,toggleSectionSelection} from '$lib/section-selection';
  import {tileAt} from '$lib/drag-select';
  import {librarySlots,type PendingUpload} from '$lib/library-pending';
  import {pendingJobStates} from '$lib/transfer-state';
  import PendingLibraryItem from '$lib/PendingLibraryItem.svelte';
  import PhoneActions,{type OpenBackyDelete} from '$lib/PhoneActions.svelte';
  import {deleteEverywhere,openBackyId,planPhoneActions,serverIds,slotKind} from '$lib/phone-actions';
  import DeviceMediaThumbnail from '$lib/DeviceMediaThumbnail.svelte';
  import {createDeviceThumbnailLoader} from '$lib/device-thumbnails';
  import {createPhoneTimeline} from '$lib/phone-timeline-source';
  import {isPhoneSlot,mergeTimeline,phoneOnlyShown,phoneScope,presenceLabels,readPhoneShow,receiptTargets,setPhoneOnlyShown,showSlots,timelineHorizon,type PhoneShow,type TimelineSlot} from '$lib/phone-timeline';
  import LibrarySkeleton from '$lib/LibrarySkeleton.svelte';
  import ContentSkeleton from '$lib/ContentSkeleton.svelte';
  import Dropdown from '$lib/Dropdown.svelte';
  import DeviceCleanup from '$lib/DeviceCleanup.svelte';
  import FreeUpSpace from '$lib/FreeUpSpace.svelte';
  import {ownApi} from '$lib/device-library';
  import DeviceCleanupHint from '$lib/DeviceCleanupHint.svelte';
  import CountRoll from '$lib/CountRoll.svelte';
  import '$lib/you-sections.css';
  import '$lib/entry.css';
  import {cleanupState} from '$lib/device-cleanup';
  import '../device-cleanup.css';
  import LibraryStoragePicker from '$lib/LibraryStoragePicker.svelte';
  import SelectMenu from '$lib/SelectMenu.svelte';
  import DestinationTree,{type DestinationFolder} from '$lib/DestinationTree.svelte';
  import {destinationPath,ensureUploadsFolder,findUploadsFolder,keptOutOfPhotos,readUploadPreference,setRecentScope,uploadPreferenceKey,uploadsDestination,uploadsFolderName,writeUploadPreference} from '$lib/upload-preference';
  import PhotosAddSheet from '$lib/PhotosAddSheet.svelte';
  import FolderHeader from '$lib/FolderHeader.svelte';
  import FolderSettingsSheet from '$lib/FolderSettingsSheet.svelte';
  import PinnedFolders from '$lib/PinnedFolders.svelte';
  import MoveSheet from '$lib/MoveSheet.svelte';
  import {canPin,keepOutCopy,listPinnedFolders,moveDestinations,pinFolder,pinnedForLocation,unpinFolder,withPinned,withShareOwners,withoutPinned,type FolderSubject,type KeepOutState,type PinnedFolder} from '$lib/folder-preferences';
  import {sharedTransition} from '$lib/animation';
  import HighlightStrip from '$lib/HighlightStrip.svelte';
  import AlbumFilmCover from '$lib/AlbumFilmCover.svelte';
  import {highlightAddress,type FilmCover} from '$lib/album-film-covers';
  import {albumHeroExtentCss,albumFilmHeroExtentCss,type AlbumHeroCover} from '$lib/album-hero';
  import {sharePerson,type SharePerson} from '$lib/received';
  import GuestAlbum from '$lib/GuestAlbum.svelte';
  import GuestFolder from '$lib/GuestFolder.svelte';
  import CollectionUpload from '$lib/CollectionUpload.svelte';
  import ShareSaveCopy from '$lib/ShareSaveCopy.svelte';
  import {sharedLibraryFolders,libraryFolderAccess,type LibraryShare,type LibraryFolder} from '$lib/library-shares';
  import {entryPaths,fromReceivedEntry,grantAccess,ownerAccess,selectionAccess,type SharedEntry} from '$lib/library-access';
  import ShareSheet from '$lib/ShareSheet.svelte';
  import AddToAlbumSheet from '$lib/AddToAlbumSheet.svelte';
  import SelectionShareSheet from '$lib/SelectionShareSheet.svelte';
  import DeleteImpact from '$lib/DeleteImpact.svelte';
  import {mediaTrace} from '$lib/media-trace';
  import {fetchUploadChunk} from '$lib/upload-retry';
  import {uploadPart} from '$lib/direct-upload';
  import {finishUpload} from '$lib/upload-finish';
  import DeviceBackupSettings from '$lib/DeviceBackupSettings.svelte';
  import DeviceSessions from '$lib/DeviceSessions.svelte';
  import {phoneFolderName} from '$lib/device-backup-setup';
  import {allowanceLabel} from '$lib/hosted-plans';
  import AdminPage from '$lib/AdminPage.svelte';
  import {applyNativeSystemBars,setNativeSystemBars,ensureNativeConnection,listenNativeDeepLinks,listenNativeSyncStatus,isNativeSyncAvailable,nativeCaughtMessage,nativePickedUploadReady,NativeSync,pickedUploadMessage,signOutNativeDevice} from '$lib/native-sync';
  import {androidAppMagicUrl,listenMagicHandoff,magicSurface,parseMagicHandoff,shouldHandoffMagic,type MagicHandoff} from '$lib/magic-handoff';
  import {backTarget,hasBackLayer,isTabEntry,navigationHistoryState,restoreNavigationHistory} from '$lib/native-back-navigation';
  import {dismissPreviewBack} from '$lib/preview-back';
  type Transfer = {id:string;file:File;parent:string|null;connectorId:string;spaceId:string;progress:number;status:'queued'|'uploading'|'done'|'error'|'cancelled';stage?:'preparing'|'direct'|'relay'|'saving';error:string;previewUrl?:string;overwrite?:boolean;retried?:boolean;canOverwrite?:boolean;replaced?:boolean;xhr?:XMLHttpRequest;controller?:AbortController};
  type BatchOperation = {id:string;albumUploadName?:string;kind:'move'|'copy';status:'pending'|'running'|'completed'|'completed_with_errors'|'cancelled';total:number;completed:number;failed:number;cancelRequested?:boolean;items?:{entryId:string;status:string;error?:string}[]};
  const playReviewEmail='playreview@openbacky.com';
  let billingTransaction='';
  let authProvider:'native'|'magic'='native',guestId='',folderGuestId='',signupEnabled=false,signupMode=false,newSpace=false,turnstileSiteKey='';
  let codeChallenge='',codeResendAt=0,codeExpiresAt=0;
  let ready=false, user:User|null=null, setup=false, email='', password='', setupToken='', setupKeyHelp='', adminResetOffered=false, resetting=false, authError='', busy=false, magicSent=false, magicHandoff:MagicHandoff|null=null;
  $: reviewMode=authProvider==='magic'&&email.trim().toLowerCase()===playReviewEmail;
  // A likely domain typo is offered once, on the first Continue (click or Enter), never mid-typing.
  let emailChecked='';
  $: emailHint=authProvider==='magic'&&!reviewMode&&emailChecked===email?emailSuggestion(email):'';
  function submitEmail(event:SubmitEvent){if(authProvider==='magic'&&emailChecked!==email&&emailSuggestion(email)){event.preventDefault();emailChecked=email;return;}void requestCode(event);}
  $: if(!reviewMode&&authProvider==='magic')password='';
  type View='you'|'inbox'|'search'|'files'|'albums'|'shares'|'received'|'storage'|'connectors'|'users'|'account'|'billing'|'trash'|'activity'|'operations'|'device-backup'|'device-cleanup'|'free-up-space'|'config';
  const pageRefresh=setPageRefresh(writable<(()=>Promise<void>)|null>(null));
  // Photos is the media view; Files switches between Documents and All files and remembers the side.
  const libraryModes:LibraryMode[]=['documents','files'];
  const libraryLabels={media:'Photos',documents:'Documents',files:'All files'};
  let filesMode:LibraryMode='files';
  $: if(view==='files'&&libraryMode!=='media')filesMode=libraryMode;
  $: tab=shellTab({view,libraryMode,parent},isNativeSyncAvailable());
  $: shellTabs=barTabs(isNativeSyncAvailable());
  $: destinationContext={role:user?.role||'',isSuperadmin:!!user?.isSuperadmin,authProvider,nativePlatform:Capacitor.isNativePlatform(),nativeSync:isNativeSyncAvailable()} satisfies DestinationContext;
  $: sidebarGroups=sidebarSections(destinationContext);
  // The sidebar marks the open tab, or the You section the page belongs to (Storage keeps its sub-pages).
  $: sidebarActive=tab&&!youSections.has(view)?(tab==='backup'?'device-backup':tab):view==='connectors'?'storage':view==='device-cleanup'?(cleanupFrom==='free-up-space'?'free-up-space':null):youSections.has(view)&&view!=='you'?view:null;
  function openSidebarEntry(entry:SidebarEntry){if(entry.tab)openTab(entry.tab);else if(entry.destination)void openDestination(entry.destination);}
  $: youSection=youSections.has(view)&&view!=='you'&&view!=='connectors';
  let addSheet=false,blobButton:HTMLButtonElement|null=null,searchButton:HTMLButtonElement|null=null,archiveSearch:ArchiveSearch|undefined;
  let fileGrid=true,documentGrid=false;
  $: setPreviewAccount(user?.id||'');
  let nativeAutoConnectAttempted=false;
  $: if(ready&&user&&!nativeAutoConnectAttempted&&isNativeSyncAvailable()){nativeAutoConnectAttempted=true;void ensureNativeConnection(phoneFolderName(user.displayName||user.username||'')).then(async connected=>{window.dispatchEvent(new Event('openbacky:cleanup-changed'));if(connected?.backupRestored)toast((await NativeSync.getStatus().catch(()=>null))?.settings.paused?'Auto Backup is set up again and still paused.':'Auto Backup is back on.');});}
  const pageViews=new Set<View>(['you','inbox','search','albums','shares','received','storage','connectors','users','account','billing','trash','activity','operations','device-backup','device-cleanup','free-up-space','config']);
  let cleanupFrom:CleanupOrigin='device-backup',backupFrom:BackupOrigin='tab';
  // The header's DeviceCleanupHint keeps scanning (Backup reads it too); You shows what it found.
  $: cleanupReady=$cleanupState.loading||$cleanupState.error?0:$cleanupState.items.reduce((sum,item)=>sum+item.size,0);
  // phoneAlbum: the phone media folder open on /albums/phone (Android app only).
  let phoneAlbum='',seriesPage='';
  let view:View='files', albumId:string|null=null, libraryMode:LibraryMode='media', parent:string|null=null, entries:Entry[]=[], breadcrumbs:{id:string;name:string}[]=[];
  let connections:Connector[]=[], locationId='root',locationPickerOpen=false,spaceId='',spaceEmail='';
  let lastLibraryLocation:{userId:string;spaceId:string;id:string}|null=null;
  $: if(!user)lastLibraryLocation=null;else if(view==='files'&&!receivedShare)lastLibraryLocation={userId:user.id,spaceId,id:locationId};
  let libraryShares:LibraryShare[]=[],sharedLibrary=false,libraryShareId='';
  $: libraryLocations=[...connections,...[...new Map(libraryShares.filter(share=>share.location.id&&!connections.some(c=>c.id===share.location.id)).map(share=>[share.location.id,share.location])).values()]];
  $: sharedOnlyLocation=!!locationId&&!['root','all'].includes(locationId)&&!connections.some(c=>c.id===locationId)&&libraryShares.some(share=>share.location.id===locationId);
  $: libraryNavigationOnly=sharedLibrary||sharedOnlyLocation;
  let sharedOwner:{id?:string;display_name?:string|null;username?:string|null;avatar_version?:number}|null=null,savingItems:{id:string;name:string;libraryShare?:Entry['libraryShare']}[]|null=null;
  $: libraryDownloadShare=libraryShares.find(share=>share.allowDownload&&breadcrumbs.some(crumb=>crumb.id===share.entryId))?.id||'';
  $: libraryGrant=receivedShare&&receivedDetail?{id:receivedShare,permission:receivedDetail.permission,allowDownload:!!receivedDetail.allowDownload}:libraryShares.find(share=>share.id===libraryShareId)||null;
  $: sharedAccess=sharedLibrary&&(libraryGrant||receivedShare)?grantAccess(libraryGrant||{id:receivedShare||'',permission:'VIEW',allowDownload:false}):ownerAccess();
  $: folderAccess=!receivedShare&&libraryDownloadShare&&sharedAccess.shareId?{...sharedAccess,download:true,saveCopy:true}:sharedAccess;
  $: bulkAccess=selectionAccess(bulkItems,folderAccess);
  $: access=modal&&selected?.libraryShare?grantAccess(selected.libraryShare):modal&&!selected&&bulkItems.length?bulkAccess:folderAccess;
  $: sharedRoleLabel=libraryGrant?.permission==='MANAGE'?'Manage':libraryGrant?.permission==='CONTRIBUTE'?'Contribute':'View';
  function sharedListingParams(){const listingView=libraryMode==='documents'?'documents':libraryMode==='media'&&!q?'media':'files';return addCollectionFilters(new URLSearchParams({sort:librarySort,direction:libraryDirection,view:listingView}),{name:libraryName,tag:'',favourite:libraryFavourite,from:libraryFrom,to:libraryTo,...(libraryMode==='media'?{takenFrom,takenTo}:{}),fileType:libraryFileType});}
  function itemAccess(entry:Entry){return entry.libraryShare?grantAccess(entry.libraryShare):folderAccess;}
  function itemPaths(entry:{id:string;libraryShare?:Entry['libraryShare']}){return entryPaths(entry,entry.libraryShare?grantAccess(entry.libraryShare):folderAccess,entry.libraryShare?.downloadId||(receivedShare?'':libraryDownloadShare));}
  $: libraryFeedView=view==='files'&&(libraryMode==='media'||libraryMode==='documents')&&!parent&&!q&&!spaceId&&!receivedShare;
  $: previewAccess=preview?itemAccess(preview):access;
  function entryHasMenu(entry:Entry){const access=itemAccess(entry),item=entry as SharedEntry;return access.rename(item)||access.move||access.copy||(access.album&&item.kind==='file'&&['image','video'].includes(item.preview_kind||''))||!!item.preview_kind||(access.download&&item.kind==='file')||access.details||access.share||access.remove(item);}
  let preview:TimelineSlot|null=null,publicPreview=false;
  $: managedName=authProvider==='magic'?'openBacky storage':'Local disk';
  $: locationName=locationId==='root'?'Library':locationId==='all'?'All files':libraryLocations.find(c=>c.id===locationId)?.name||managedName;
  $: locationCrumb=locationId==='root'?'All locations':locationId==='all'?'All files':locationId?libraryLocations.find(c=>c.id===locationId)?.name||'Storage':managedName;
  let storage:{plan?:string;giftBytes?:number;used:number;quota:number;maxUpload:number;files:number;managedUsed?:number;connectedUsed?:number;householdManagedUsed?:number;recovery?:{state:string;deadline:number;daysRemaining:number;limitBytes:number}|null}={used:0,quota:0,maxUpload:0,files:0}, q='', loading=false, message='', loadError='', limit=500, grid=true, sidebar=false, sidebarExpanded=false;
  const selectionLimit=100;
  let selecting=false,selectionToast='',libraryControlsOpen=false;
  // Wide screens keep the Library views beside the page title; narrower ones give them their own row.
  let wideHeader=false,addMenu=false;
  // One line under the page title says what the page is for; it sits beside the title on wide screens.
  let inboxSummary='';
  // The running version, plus a newer release for administrators of a self-hosted server.
  // Each visit to these pages asks again once the last answer is stale (see server-release.ts).
  let release:ServerRelease|null=null;
  $: releaseFor=user&&(view==='you'||view==='account'||view==='users')?user.id:'';
  $: if(!user)release=null;
  $: if(releaseFor)loadRelease(releaseFor);
  function loadRelease(id:string){void serverRelease(id).then(value=>{if(user?.id===id&&value)release=value;});}
  const accountSections=[['account-profile','Profile',UserRound],['account-signin','Sign-in',KeyRound],['account-devices','Devices',Smartphone]] as const;
  $: pageSubtitle=view==='inbox'?inboxSummary:view!=='you'&&view!=='albums'&&view!=='files'&&view!=='search'&&view!=='device-backup'&&view!=='device-cleanup'&&view!=='free-up-space'&&view!=='config'&&view!=='billing'&&!receivedShare?(q?'Matching files and folders in '+locationName+'.':view==='shares'||view==='received'?'With you and by you':view==='storage'?'Your usage and storage locations, together.':view==='users'?'Private spaces for the people you invite.':view==='account'?'Manage your profile, privacy and sign-in.':view==='operations'?'Check preview processing and storage cleanup.':view==='trash'?'Recover deleted files before they are removed for good.':view==='activity'?'Review account, sharing, and file changes.':'Room for the things that matter.'):'';
  onMount(()=>{const query=matchMedia('(min-width:1024px)'),sync=()=>wideHeader=query.matches;sync();query.addEventListener('change',sync);return()=>query.removeEventListener('change',sync);});
  $: librarySelection=selecting||bulkSelected.size>0;
  $: photosView=view==='files'&&libraryMode==='media'&&!q;
  // Loaded items, '+' while more can load: in the toolbar, or the View options summary on phones.
  $: photosCount=timelineFiles.length.toLocaleString()+(moreMedia?'+':'')+(timelineFiles.length===1?' item':' items');
  // Recently added is Photos sorted by date added, newest first, so View options and the chip agree.
  $: recentlyAdded=librarySort==='uploaded'&&libraryDirection==='desc';
  function toggleRecentlyAdded(){librarySort=recentlyAdded?'created':'uploaded';libraryDirection='desc';if(libraryGrouping==='none')libraryGrouping='month';void changeLibraryControls('sort');}
  let librarySort:MediaSort='created',libraryDirection:SortDirection='desc',libraryGrouping:DateGrouping='month';
  let libraryFavourite=false,libraryTag='',libraryFrom='',libraryTo='',takenFrom='',takenTo='',libraryName='',libraryFileType:FileTypeFilter='';
  let loadAction:'refresh'|'more'='refresh';
  let shareState=readSharedLinksViewState(new URLSearchParams());
  let modal:''|'folder'|'rename'|'delete'|'move'|'copy'|'share'|'details'|'bulk-move'|'bulk-copy'|'album'|'bulk-album'|'bulk-download'|'bulk-share'='', selected:any=null, inputName='', modalError='', menu:string|null=null;
  let permanentDelete=false,deleteImpactReady=false;
  let deleteItems:Entry[]=[],deleteOwnedItems:Entry[]=[],deleteSharedItems:Entry[]=[];
  let nextCursor:string|null=null;
  let folders:{id:string;parent:string|null;name:string;connector_id:string|null;keep_out_of_photos?:number|boolean|null}[]=[],foldersLoaded=false, destination='', uploadDestination='', bulkSelected=new Set<string>();
  let recoverable:any[]=[],browserUploadIds:string[]=[];
  $: visibleRecoverable=(isNativeSyncAvailable()?recoverable.filter(upload=>browserUploadIds.includes(upload.id)):recoverable).filter(upload=>!collectionUploads.items.some(t=>t.id===upload.id&&t.status==='done'));
  function browserUploadKey(){return `openbacky-browser-uploads:${user?.id}:${spaceId}`;}
  function loadBrowserUploadIds(){try{const ids=JSON.parse(localStorage.getItem(browserUploadKey())||'[]');browserUploadIds=Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string'):[];}catch{browserUploadIds=[];}}
  function saveBrowserUploadIds(){try{localStorage.setItem(browserUploadKey(),JSON.stringify(browserUploadIds));}catch{/* Uploads still work when local storage is unavailable. */}}
  function rememberBrowserUpload(id:string){if(!isNativeSyncAvailable())return;browserUploadIds=[...new Set([...browserUploadIds,id])];saveBrowserUploadIds();}
  function forgetBrowserUpload(id:string){if(!isNativeSyncAvailable())return;browserUploadIds=browserUploadIds.filter(value=>value!==id);saveBrowserUploadIds();}
  let receivedShare:string|null=null,receivedDetail:ReceivedDetail|null=null;
  let albumListState=readAlbumViewState(new URLSearchParams()),albumMediaState=readAlbumViewState(new URLSearchParams(),true),albumCanAdd=false;
  let albumHeading:{id:string;title:string;cover:AlbumHeroCover|null;film?:FilmCover;detail:string;people:Snippet|null}|null=null;
  $: heroFilm=view==='albums'&&albumId&&albumHeading?.id===albumId?albumHeading.film:undefined;
  $: albumHero=view==='albums'&&albumId&&albumHeading?.id===albumId?albumHeading.cover:null;
  /** Closing an album reverses its card's morph: the hero shrinks back into the card once the list draws it (or fades). */
  function closeAlbum(){
    const id=albumId,from=document.querySelector('.album-hero-cover'),card=()=>id?document.querySelector(`[data-album-id="${CSS.escape(id)}"] .album-card-cover`):null;
    // Once scrolled, the cover has faded and risen; a morph would fly it back in from above the page.
    if(!from||scrollY>48){openAlbum(null);return;}
    sharedTransition(async()=>{openAlbum(null);await tick();for(let waited=0;!card()&&waited<300;waited+=50)await new Promise(done=>setTimeout(done,50));},{direction:'back',from:{'album-cover':from},to:()=>({'album-cover':card()}),root:document.querySelector('.albums-workspace'),spring:'space-slow',timeout:900});
  }
  let transfers:Transfer[]=[], transfersOpen=false, batches:BatchOperation[]=[], batchesOpen=true, dismissedBatchIds=new Set<string>(), batchTimer:ReturnType<typeof setTimeout>|undefined, input:HTMLInputElement, online=true, listRequest=0,folderListRequest=0;
  let albumPicking=false,albumShareFor='',albumShareWay:'household'|'external'|'link'='household';
  // Sharing and adding to albums use their own sheets rather than the shared dialog.
  const sheetModals=['share','album','bulk-album','bulk-share'];
  function shareAlbumNext(id:string,way:'household'|'external'|'link'='household'){albumShareFor=id;albumShareWay=way;openAlbum(id);}
  let unread=0,snapshotAt=0,albumCreateRequest=0,albumAddRequest=0;
  let albumLinkToken='',publicToken='', sharedFile:{name:string;size:number;expires:number;kind?:string|null}|null=null, publicError='';
  let toastTimer:ReturnType<typeof setTimeout>;
  $: active=transfers.filter(t=>t.status==='uploading'||t.status==='queued').length;
  $: completedTransfers=transfers.filter(t=>t.status==='done').length;
  $: uploadingTransfers=transfers.filter(t=>t.status==='uploading').length;
  $: waitingTransfers=transfers.filter(t=>t.status==='queued').length;
  $: visibleBatches=batches.filter(batch=>!dismissedBatchIds.has(batch.id));
  $: visibleActiveBatches=visibleBatches.filter(batch=>batch.status==='pending'||batch.status==='running').length;
  $: managedFiles=Math.max(0,storage.files-connections.reduce((total,c)=>total+c.files,0));
  $: locationFiles=locationId==='root'||locationId==='all'?storage.files:locationId?(connections.find(c=>c.id===locationId)?.files||0):managedFiles;
  $: aggregateLocation=!parent&&(locationId==='root'||locationId==='all')&&connections.length>0;
  $: addDestinationPath=parent?[locationCrumb,...breadcrumbs.map(crumb=>crumb.name)].join(' / '):aggregateLocation?'All locations':locationId==='root'||locationId==='all'?managedName:locationName;
  $: addDestinationName=parent?breadcrumbs.at(-1)?.name||'this folder':addDestinationPath;
  $: uploadUnavailable=!online||storage.maxUpload<=0||libraryNavigationOnly||!!receivedShare;

  $: createFolderDisabled=!online||!!q||view!=='files'||libraryNavigationOnly||!!receivedShare;
  $: createFolderDetail=!online?'Reconnect to create a folder':q?'Open a folder or storage location first':aggregateLocation?'Choose a storage location or folder next':parent?`Inside ${addDestinationName}`:`At the top level of ${addDestinationName}`;
  $: storageBreakdownAvailable=typeof storage.managedUsed==='number'&&typeof storage.connectedUsed==='number';
  $: connectedUsed=storage.connectedUsed??0;
  $: managedUsed=storage.managedUsed??0;
  $: personalPercentage=storage.quota ? Math.min(100,managedUsed/storage.quota*100) : 0;
  $: householdOthers=storage.householdManagedUsed===undefined?0:Math.max(0,storage.householdManagedUsed-managedUsed);
  $: title=q.trim()&&view!=='search'?'Search results':view==='inbox'?'Inbox':view==='search'?'Search':view==='albums'?'Albums':view==='you'?'You':view==='shares'||view==='received'?'Shared':view==='free-up-space'?'Free up space':view==='storage'?'Storage':view==='users'?'Household':view==='account'?'Profile and sign-in':view==='billing'?'Plans & billing':view==='trash'?'Trash':view==='activity'?'Activity':view==='operations'?'System status':view==='config'?'Admin':view==='device-backup'?'Device backup':view==='device-cleanup'?'Free up space':breadcrumbs.at(-1)?.name||(libraryMode==='media'?'Photos':'Files');
  $: libraryFilterActive=!!(libraryFavourite||libraryTag||libraryFrom||libraryTo||photosView&&(takenFrom||takenTo)||libraryName||libraryFileType)||phoneRules.marks&&phoneShow!=='all';
  $: visibleEntries=entries.filter(entry=>(view!=='files'||libraryMode!=='documents'||isDocumentFile(entry))&&matchesFileType(entry,libraryFileType));
  $: sortedEntries=online?visibleEntries:sortEntries(visibleEntries,librarySort,libraryDirection,view==='files'&&libraryMode==='files');
  let wakeActivity=()=>{};
  let pendingActivity:{owner:string;pending:PendingUpload[];latest:string|null}|null=null;
  $: activityOwner=view==='files'&&!user?.mustChangePassword&&user?.onboardingComplete!==false&&online&&!spaceId&&!sharedLibrary&&!libraryShareId&&!receivedShare&&!q?user?.id||'':'';
  $: pendingUploads=activityOwner&&pendingActivity?.owner===activityOwner&&!libraryFavourite&&!libraryTag?pendingActivity.pending:[];
  $: displayedEntries=librarySlots(sortedEntries,pendingUploads,
    {mode:libraryMode,parent,location:locationId,feed:libraryFeedView,name:libraryName,fileType:libraryFileType,from:libraryFrom,to:libraryTo,takenFrom,takenTo,sort:librarySort,direction:libraryDirection,more:!!nextCursor});
  let pausedDevice='',pausedQuery='',pausedRequest=0,pausedUploadIds=new Set<string>();
  $: void matchPausedUploads(activityOwner,pausedDevice,pendingUploads);
  async function matchPausedUploads(owner:string,device:string,pending:PendingUpload[]){
    const key=owner&&device&&pending.length?JSON.stringify([owner,device,pending.map(upload=>upload.id)]):'';
    if(key===pausedQuery)return;
    pausedQuery=key;
    const request=++pausedRequest;
    pausedUploadIds=new Set();
    if(!key)return;
    const remaining=new Set(pending.map(upload=>upload.id)),matched=new Set<string>();
    let cursor:string|null=null;
    try{
      // A server session shares its ID with the native job that created it.
      do{
        const page=await NativeSync.listJobs({states:pendingJobStates.filter(state=>state!=='FAILED_PERMANENT'),cursor,limit:200});
        if(request!==pausedRequest)return;
        for(const job of page.jobs)if(remaining.delete(job.id))matched.add(job.id);
        cursor=page.nextCursor;
      }while(cursor&&remaining.size);
      pausedUploadIds=matched;
    }catch{if(request===pausedRequest)pausedQuery='';}
  }
  // Photos on the Android app merges this phone's media by date (src/lib/phone-timeline.ts has the rules).
  // Phone tiles can be selected (bulkSelected holds their `phone:` ids), but every server action reads
  // bulkItems, which serverIds() keeps to openBacky entries; phone actions go through PhoneActions.
  const phoneTimeline=createPhoneTimeline();
  let phoneShow:PhoneShow='all',phoneOnly=phoneOnlyShown(),phoneAccessDismissed=false,phoneExtendedFor='',phoneThumbnailUser='';
  let phoneThumbnails=createDeviceThumbnailLoader(input=>NativeSync.deviceThumbnail(input));
  // A phone preview cache never outlives the account that loaded it.
  $: if((user?.id||'')!==phoneThumbnailUser){if(phoneThumbnailUser&&preview?.phone)preview=null;phoneThumbnailUser=user?.id||'';phoneThumbnails.dispose();phoneThumbnails=createDeviceThumbnailLoader(input=>NativeSync.deviceThumbnail(input));phoneAccessDismissed=readPhoneAccessDismissed();}
  $: phoneRules=phoneScope({available:isNativeSyncAvailable(),photosFeed:photosView&&libraryFeedView&&online&&!sharedLibrary&&!libraryShareId,sort:librarySort,direction:libraryDirection,location:locationId,favourite:libraryFavourite,tag:libraryTag,name:libraryName,from:libraryFrom,to:libraryTo,fileType:libraryFileType,phoneOnly});
  $: phoneTimeline.activate(user&&phoneRules.marks?user.id+':'+listRequest:'',user?.id||'',takenFrom,takenTo);
  $: phoneReady=phoneRules.marks&&$phoneTimeline.status==='ready';
  $: phoneUnavailable=phoneRules.marks&&$phoneTimeline.status==='unavailable';
  $: phoneFilterUnavailable=phoneRules.marks&&!phoneReady&&phoneShow!=='all';
  $: includePhoneTiles=phoneRules.phoneTiles&&(!(takenFrom||takenTo)||$phoneTimeline.contentPaging);
  $: mediaSlots=(libraryMode==='media'&&!q?displayedEntries.filter(entry=>entry.kind==='file'&&(entry.preview_kind==='image'||entry.preview_kind==='video')):[]) as TimelineSlot[];
  $: photoSlots=librarySort==='created'?[...mediaSlots].sort((a,b)=>(photoCalendarTime(a)-photoCalendarTime(b))*(libraryDirection==='desc'?-1:1)):mediaSlots;
  $: serverOldest=photoSlots.reduce((oldest,entry)=>entry.pendingUpload?oldest:Math.min(oldest,photoCalendarTime(entry)),Infinity);
  // The phone keeps pace with each server page, a few pages at a time; Load more reads the rest.
  // Keyed per listing too: a refresh restarts the phone at page 1 even when the server page is the same.
  $: if(phoneReady&&nextCursor&&listRequest+':'+serverOldest!==phoneExtendedFor){phoneExtendedFor=listRequest+':'+serverOldest;void phoneTimeline.extend(serverOldest);}
  $: phoneHorizon=phoneReady?timelineHorizon({more:!!nextCursor,oldest:serverOldest},{more:!!$phoneTimeline.nextCursor,oldest:$phoneTimeline.oldest}):-Infinity;
  $: timelineSlots=phoneReady?showSlots(mergeTimeline(photoSlots,$phoneTimeline.items,{receipts:$phoneTimeline.receipts,horizon:phoneHorizon,covered:$phoneTimeline.nextCursor?$phoneTimeline.oldest:-Infinity,phoneTiles:includePhoneTiles,kind:phoneRules.kind,limited:$phoneTimeline.limited,pendingJobs:new Set(pendingUploads.map(upload=>upload.id))}),phoneShow):phoneFilterUnavailable?[]:photoSlots;
  $: if(phoneReady&&includePhoneTiles)void phoneTimeline.confirm(receiptTargets($phoneTimeline.items,new Set(photoSlots.map(entry=>entry.id)),$phoneTimeline.receipts,nextCursor?serverOldest:-Infinity));
  $: phoneMore=phoneReady&&!!$phoneTimeline.nextCursor&&(includePhoneTiles||phoneShow!=='all');
  $: notBackedUp=phoneReady&&phoneShow==='not-backed-up'?timelineSlots.filter(slot=>slot.presence==='phone').length:0;
  const uploadTime=(entry:Entry)=>entry.created;
  $: timelineDate=librarySort==='created'?(photosView?photoCalendarTime:mediaDate):uploadTime;
  $: timelineFiles=photosView?timelineSlots.filter(slot=>!slot.pendingUpload):selectableFiles;
  $: mediaGroups=libraryMode==='media'&&!q?groupEntries(timelineSlots,libraryGrouping,libraryDirection,librarySort,photoCalendarTime):[];
  const phoneAccessKey=()=>'openbacky.phone-timeline.access-card.'+(user?.id||'');
  function readPhoneAccessDismissed(){try{return localStorage.getItem(phoneAccessKey())==='1';}catch{return false;}}
  function dismissPhoneAccess(){phoneAccessDismissed=true;try{localStorage.setItem(phoneAccessKey(),'1');}catch{/* The card stays closed for this visit. */}}
  async function allowPhoneAccess(settings=false){try{await phoneTimeline.requestAccess(settings);}catch(error){toast(nativeCaughtMessage(error));}}
  /** Load more: the phone first while it lags the loaded server window, then the server. */
  function mediaPagePosition(){return moreMedia?JSON.stringify([nextCursor,phoneMore?$phoneTimeline.nextCursor:null]):null;}
  async function loadMoreMedia(size?:number){
    const request=listRequest;
    if(phoneMore&&(!nextCursor||$phoneTimeline.oldest>=serverOldest)){
      const before=timelineFiles.length;
      await phoneTimeline.extend(-Infinity,2);await tick();
      // A phone page can consist entirely of already-visible backups. Let the
      // same tap advance the cloud feed when the merge exposed no new tile.
      if(request!==listRequest||!nextCursor||phoneFilterUnavailable||timelineFiles.length>before)return;
    }
    await loadMore(size);
  }
  function setLibraryFavourite(item:Entry,value:boolean){
    entries=entries.map(entry=>entry.id===item.id?{...entry,favourite:value}:entry);
  }
  function openPhoneSlot(slot:TimelineSlot){
    if(librarySelection){toggleSelection(slot);return;}
    if(!slot.phone)return;
    if(slot.phone.kind==='video'&&!$phoneTimeline.deviceVideoPlayback){void NativeSync.openDeviceMedia({items:[{id:slot.phone.id,revision:slot.phone.revision}]}).catch(error=>toast(nativeCaughtMessage(error)));return;}
    preview=slot;
  }
  // Step 2 actions (src/lib/phone-actions.ts has the rules). PhoneActions owns every phone trash and
  // upload; openBacky deletes come back here, to the Photos delete below.
  let phoneActions:PhoneActions|undefined,phoneActionsBusy=false,phoneDelete:OpenBackyDelete|null=null,trashRetentionDays:number|null=null,retentionAsked=false;
  $: if(modal!=='delete')phoneDelete=null;
  $: if(phoneReady&&!retentionAsked){retentionAsked=true;void api('/trash?limit=1').then(result=>{const days=Number(result.retentionDays);trashRetentionDays=Number.isFinite(days)&&days>0?days:null;}).catch(()=>{retentionAsked=false;});}
  $: notBackedUpItems=notBackedUp?timelineSlots.filter(slot=>slot.presence==='phone'&&slot.phone).map(slot=>slot.phone!):[];
  $: previewPhoneCopy=phoneReady&&preview?(preview.phone&&preview.copyId?preview.phone:timelineSlots.find(slot=>slot.id===preview?.id)?.phoneCopy):undefined;
  $: storedPreview=!!preview&&!preview.phone;
  $: viewerEntry=preview?.phone&&preview.copyId?{...preview,id:preview.copyId,created:undefined}:preview;
  $: viewerBase=preview?.phone?(preview.copyId?'/entries/'+encodeURIComponent(preview.copyId):''):preview?itemPaths(preview).base:'';
  $: phoneContext=preview?.phone?[preview.presence&&preview.presence!=='checking'?presenceLabels[preview.presence]:'Checking backup…',preview.phone.folderPath].filter(Boolean).join(' · '):'';
  function backUpViewerPhoto(){const item=preview?.phone;preview=null;if(item)void phoneActions?.backUp([item]);}
  function deleteViewerPhonePhoto(){const slot=preview;preview=null;if(slot?.phone)void phoneActions?.deleteFromPhone([slot]);}
  $: viewerEntries=(view==='files'&&libraryMode==='media'&&!q?timelineSlots:sortedEntries as TimelineSlot[]).filter(slot=>slot.kind==='file'&&slot.preview_kind&&!slot.pendingUpload&&!(slot.phone?.kind==='video'&&!slot.copyId&&!$phoneTimeline.deviceVideoPlayback));
  $: slideshowEntries=viewerEntries.filter(slot=>slot.preview_kind==='image'||slot.preview_kind==='video');
  $: viewerIndex=preview?previewIndex(viewerEntries,preview):-1;
  $: slideIndex=preview?previewIndex(slideshowEntries,preview):-1;
  $: moreMedia=!phoneFilterUnavailable&&(!!nextCursor||phoneMore);
  /** After a phone action: re-read the feed and the phone so the marks move. */
  async function phoneChanged(forget:string[]){clearSelection();wakeActivity();await refresh();await phoneTimeline.refresh(forget);}
  async function freeUpSelected(){if(phonePlan&&await phoneActions?.freeUp(phonePlan.freeUp))clearSelection();}
  function openPhoneDelete(request:OpenBackyDelete){
    // Checked before anything runs, so Everywhere never trashes a phone copy whose openBacky half would be refused.
    const refused=request.entries.filter(entry=>{const rights=itemAccess(entry);return !!rights.shareId&&!rights.remove(entry as SharedEntry);});
    if(refused.length){toast(`${refused.length.toLocaleString()} of these can’t be removed from here, so nothing was deleted.`);return;}
    modalError='';menu=null;selected=null;permanentDelete=false;phoneDelete=request;deleteImpactReady=request.entries.every(entry=>!!itemAccess(entry).shareId);modal='delete';}
  /** Photos delete: owned files to Trash (permanently only when asked), shared ones out of their shared folder. */
  async function removeEntries(items:Entry[],permanent:boolean){
    const failed:Entry[]=[];let owned=0,shared=0,firstError='';
    for(const entry of items){try{const rights=itemAccess(entry);if(rights.shareId){if(!rights.remove(entry as SharedEntry))throw Error('This file cannot be removed from here.');await api('/received/'+rights.shareId+'/items/'+entry.id,'DELETE');shared++;}else{await trashEntry(entry.id,permanent);owned++;}}catch(e){failed.push(entry);firstError ||= (e as Error).message;}}
    return {owned,shared,failed,firstError};
  }
  /** Delete… → From openBacky or Everywhere, after this dialog's impact check. Never permanent.
   *  Everywhere runs the phone step first; a cancelled or failed phone step deletes nothing here. */
  async function submitPhoneDelete(request:OpenBackyDelete){
    const byId=new Map(request.entries.map(entry=>[entry.id,entry]));let firstError='';
    const trashOpenBacky=async(ids:string[])=>{const result=await removeEntries(ids.map(id=>byId.get(id)!),false);firstError=result.firstError;const failed=new Set(result.failed.map(entry=>entry.id));return {done:ids.filter(id=>!failed.has(id)),failed:[...failed]};};
    const count=(n:number)=>n.toLocaleString()+(n===1?' item':' items');
    let lines:string[]=[],done:string[]=[],changed=false;
    if(request.scope==='everywhere'){
      const result=await deleteEverywhere(request.phone,request.targets,{trashPhone:items=>phoneActions!.trashPhone(items),trashOpenBacky});
      const phone=result.phone;
      if(!result.openBacky){
        lines=[phone?.cancelled?'Nothing was deleted. Android’s confirmation was cancelled.':phone?.unsure?'Android finished, but openBacky couldn’t re-read this phone, so nothing was deleted in openBacky. Refresh and try again.':phone?.error?'Nothing was deleted. '+phone.error:'Nothing was deleted.'];
      }else{
        done=result.openBacky.done;
        lines=[phone?.trashed.length?`${count(phone.trashed.length)} moved to this phone’s trash.`:'',done.length?`${count(done.length)} moved to openBacky Trash.`:'',
          result.skipped.length?`${count(result.skipped.length)} stayed in openBacky because ${result.skipped.length===1?'its':'their'} phone copy wasn’t deleted.`:'',
          result.openBacky.failed.length?`${count(result.openBacky.failed.length)} couldn’t be removed from openBacky. ${firstError}`:''];
      }
      changed=!!phone?.trashed.length||done.length>0;
    }else{
      const result=await trashOpenBacky(request.entries.map(entry=>entry.id));done=result.done;
      if(!done.length)throw Error(request.entries.length===1?firstError:`None of the selected files could be removed. ${firstError}`);
      lines=[`${count(done.length)} moved to openBacky Trash.`,result.failed.length?`${count(result.failed.length)} couldn’t be changed. ${firstError}`:''];
      changed=true;
    }
    // Nothing changed (a cancelled phone step): the selection stays, so the person can try again.
    modal='';toast(lines.filter(Boolean).join(' '));
    if(changed)await phoneChanged(done);
  }
  $: fileGroups=libraryGrouping==='none'||!isDateSort(librarySort)?[{key:'all',label:'All items',stamp:0,entries:displayedEntries}]:[...(displayedEntries.some(entry=>entry.kind==='folder')?[{key:'folders',label:'Folders',stamp:0,entries:displayedEntries.filter(entry=>entry.kind==='folder')}]:[]),...groupEntries(displayedEntries.filter(entry=>entry.kind==='file'),libraryGrouping,libraryDirection,librarySort)];
  // A folder lists from its own storage, so an address without ?storage= (a reload or a shared link) still opens it.
  function listingConnector(){return locationId==='root'?(parent?'':'all'):locationId;}
  function libraryFilterParams(params:URLSearchParams){return addCollectionFilters(params,{name:libraryName,tag:libraryTag,favourite:libraryFavourite,from:libraryFrom,to:libraryTo,...(libraryMode==='media'?{takenFrom,takenTo}:{}),fileType:libraryFileType});}
  $: selectableFiles=sortedEntries.filter(entry=>entry.kind==='file'&&(!(view==='files'&&libraryMode==='media'&&!q)||entry.preview_kind==='image'||entry.preview_kind==='video'));
  // What selection walks: openBacky files, plus phone tiles in timeline order on the Android app.
  $: selectionOrder=phoneReady?(timelineFiles as TimelineSlot[]).filter(slot=>!!slot.phone||selectableIds.has(slot.id)).map(slot=>slot.id):selectableFiles.map(entry=>entry.id);
  $: selectableIds=new Set(selectableFiles.map(entry=>entry.id));
  $: selectionIds=new Set(selectionOrder);
  $: canSelectLoaded=selectionOrder.some(id=>!bulkSelected.has(id))&&(phoneReady?selectedSlots.length:bulkItems.length)<selectionLimit;
  $: availableEntries=entries;
  $: bulkServerIds=new Set(serverIds(bulkSelected));
  $: bulkItems=availableEntries.filter(entry=>bulkServerIds.has(entry.id)&&entry.kind==='file');
  // The selected timeline tiles and what they can do (phone-actions.ts); only with phone tiles on screen.
  $: selectedSlots=phoneReady?(timelineFiles as TimelineSlot[]).filter(slot=>bulkSelected.has(slot.id)):[];
  $: phonePlan=selectedSlots.some(slot=>slotKind(slot)!=='cloud')?planPhoneActions(selectedSlots,{deviceTrash:$phoneTimeline.deviceTrash}):null;
  $: bulkMediaItems=bulkItems.filter(entry=>entry.preview_kind==='image'||entry.preview_kind==='video');
  $: bulkSize=bulkItems.reduce((total,entry)=>total+entry.size,0);
  $: deleteItems=phoneDelete?phoneDelete.entries:selected?[selected]:bulkItems;
  $: deleteOwnedItems=deleteItems.filter(entry=>!entry.libraryShare&&!folderAccess.shareId);
  $: deleteSharedItems=deleteItems.filter(entry=>!!entry.libraryShare||!!folderAccess.shareId);
  $: deleteMixed=deleteOwnedItems.length>0&&deleteSharedItems.length>0;
  $: deleteOnlyShared=deleteSharedItems.length>0&&!deleteOwnedItems.length;
  $: destinationLocationChoices=[
    ...(modal==='move'&&selected?.kind==='folder'&&selected.connector_id?[]:[{id:'managed',name:managedName}]),
    ...connections.filter(connection=>modal!=='move'||selected?.kind!=='folder'||connection.id===selected.connector_id).map(connection=>({id:connection.id,name:connection.name}))
  ];
  $: breadcrumbFolders=breadcrumbs.map((crumb,index)=>({...crumb,parent:index?breadcrumbs[index-1].id:null,connector_id:locationId&&locationId!=='root'&&locationId!=='all'?locationId:null}));
  $: knownFolders=[...new Map([...folders,...(sharedLibrary?[]:breadcrumbFolders),...entries.filter(entry=>entry.kind==='folder'&&!(entry as LibraryFolder).householdShared)].map(folder=>[folder.id,folder])).values()];
  $: destinationBlockedFolders=(()=>{const blocked=new Set<string>();if(!selected||!['move','copy'].includes(modal))return blocked;blocked.add(selected.id);let changed=true;while(changed){changed=false;for(const folder of folders)if(folder.parent&&blocked.has(folder.parent)&&!blocked.has(folder.id)){blocked.add(folder.id);changed=true;}}return blocked;})();
  $: destinationFolders=knownFolders.filter(folder=>!destinationBlockedFolders.has(folder.id)&&(modal!=='move'||selected?.kind!=='folder'||folder.connector_id===selected.connector_id));
  async function completeListingForSort(){await refresh();}
  // A date jump walks the listing with the largest page the API allows, halving its round trips.
  const jumpPage=200;
  // The months that hold items, for Jump to a date's years and month grid. One request scans the
  // whole feed, so reuse it for two minutes per account and listing unless an upload has landed.
  let libraryMonths:Set<number>|null=null,monthsKey='',monthsAt=0;
  function loadLibraryMonths(params:URLSearchParams){
    if(!user||!libraryFeedView||!isDateSort(librarySort)){libraryMonths=null;monthsKey='';return;}
    const query=new URLSearchParams(params);for(const name of ['direction','cursor'])query.delete(name);query.set('timeZone',Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');
    // The account is part of the key, so another sign-in never reuses or receives these counts.
    const key=user.id+'?'+query;if(key===monthsKey&&Date.now()-monthsAt<120000)return;
    if(key!==monthsKey)libraryMonths=null;monthsKey=key;monthsAt=Date.now();
    void api('/library-feed/months?'+query).then(result=>{if(monthsKey===key)libraryMonths=knownMonths(result.months);}).catch(()=>{if(monthsKey===key)monthsAt=0;/* The sheet falls back to loaded months. */});
  }
  async function jumpToLibraryDate(value:string,signal?:AbortSignal,month=false){if(!value||loading)return false;const request=listRequest;return seekMediaDate({value,date:timelineDate,items:()=>timelineFiles,cursor:mediaPagePosition,scrollTarget:id=>photoGrid?.scrollTarget(id),loadMore:()=>loadMoreMedia(jumpPage),sort:librarySort,direction:libraryDirection,target:'#library-view-panel',current:()=>request===listRequest,signal,month});}
  let timeline:MobileTimeline|undefined,photoGrid:GridNavigation<TimelineSlot>|undefined;
  $: windowPhotos=timelineSlots.length>virtualGridThreshold;
  function icon(entry:Entry) { return entry.kind==='folder'?Folder:entry.mime?.startsWith('image/')?FileImage:entry.mime?.startsWith('video/')?FileVideo:entry.mime?.startsWith('audio/')?Music2:/pdf|text|document/.test(entry.mime||'')?FileText:FileIcon; }
  // The serial lets a repeated message show again as its own toast.
  let toastSerial=0;
  function toast(text:string) { message=text; toastSerial++; clearTimeout(toastTimer); toastTimer=setTimeout(()=>message='',4500); }
  function scheduleBatchRefresh(next=batches){clearTimeout(batchTimer);if(next.some(batch=>batch.status==='pending'||batch.status==='running'))batchTimer=setTimeout(()=>void loadBatches(),1500);}
  function setBatches(next:BatchOperation[]){const dismissed=new Set(dismissedBatchIds);for(const batch of next)if(batch.status==='completed')dismissed.add(batch.id);dismissedBatchIds=dismissed;batches=next;scheduleBatchRefresh(next);}
  function showBatch(batch:BatchOperation){const dismissed=new Set(dismissedBatchIds);dismissed.delete(batch.id);dismissedBatchIds=dismissed;batches=[batch,...batches.filter(item=>item.id!==batch.id)];batchesOpen=true;scheduleBatchRefresh();}
  function dismissBatches(){dismissedBatchIds=new Set([...dismissedBatchIds,...visibleBatches.map(batch=>batch.id)]);batchesOpen=false;}
  async function loadBatches(refreshLibrary=true){try{const next=(await api('/batches')).batches as BatchOperation[];setBatches(next);if(refreshLibrary&&!next.some(batch=>batch.status==='pending'||batch.status==='running'))await refresh();}catch{/* The normal page error remains the primary recovery path. */}}
  async function batchAction(batch:BatchOperation,action:'cancel'|'retry'){try{await api(`/batches/${batch.id}/${action}`,'POST');await loadBatches();toast(action==='cancel'?'Stopping after the current file…':'Retrying failed files…');}catch(e){toast((e as Error).message);}}
  function receivedBatch(batch:BatchOperation){showBatch(batch);toast(`${batch.total} ${batch.total===1?'file':'files'} queued to save.`);}
  function clearSelectionFeedback(){if(selectionToast&&message===selectionToast){message='';clearTimeout(toastTimer);}selectionToast='';}
  function selectionLimitToast(text:string){selectionToast=text;toast(text);}
  function clearSelection(){clearSelectionFeedback();bulkSelected=new Set();selecting=false;}
  function loadedSelection(){return new Set([...bulkSelected].filter(id=>selectionIds.has(id)));}
  async function clearSelectedFiles(){clearSelectionFeedback();bulkSelected=new Set();selecting=true;await tick();const trigger=document.querySelector<HTMLButtonElement>('.library-select-loaded');(trigger&&!trigger.disabled?trigger:document.querySelector<HTMLButtonElement>('.library-select'))?.focus();}
  function selectLoadedFiles(){
    if(loading||loadError||!canSelectLoaded)return;
    clearSelectionFeedback();const next=loadedSelection();for(const id of selectionOrder){if(next.size>=selectionLimit)break;next.add(id);}
    bulkSelected=next;selecting=true;menu=null;
    if(next.size===selectionLimit)selectionLimitToast(`${selectionLimit}-file selection limit reached. Deselect a file to choose another.`);
  }
  function groupFileIds(items:Entry[]){return items.filter(entry=>selectionIds.has(entry.id)).map(entry=>entry.id);}
  function toggleLibraryGroup(items:Entry[]){
    if(loading||loadError)return;
    const result=toggleSectionSelection(loadedSelection(),groupFileIds(items),selectionLimit);
    clearSelectionFeedback();bulkSelected=result.selected;selecting=!filesEmptied(result.selected);menu=null;
    if(result.limited)selectionLimitToast(`You can select up to ${selectionLimit} files. Some items in this section are not selected.`);
  }
  // Photos and Files leave selection mode once a tile or section leaves nothing selected, as
  // Clear does, so the bottom bar returns. Select with nothing chosen still enters the mode.
  const filesEmptied=(next:Set<string>)=>view==='files'&&next.size===0;
  function toggleSelection(entry:Entry){
    if(!selectionIds.has(entry.id))return;
    selecting=true;menu=null;const next=loadedSelection();
    if(next.has(entry.id))next.delete(entry.id);
    else if(next.size>=selectionLimit){bulkSelected=next;selectionLimitToast(`You can select up to ${selectionLimit} files. Deselect a file to choose another.`);return;}
    else next.add(entry.id);
    clearSelectionFeedback();bulkSelected=next;if(filesEmptied(next))selecting=false;if(next.size===selectionLimit)selectionLimitToast(`${selectionLimit}-file selection limit reached. Deselect a file to choose another.`);
  }
  function openOrToggleSelection(entry:Entry,origin?:HTMLElement|null){librarySelection&&entry.kind==='file'?toggleSelection(entry):openEntry(entry,origin);}
  // Photos: a long press opens the tile's sheet; long press and drag selects across tiles.
  let actionEntry:Entry|null=null,actionSheet=false,actionOrigin:HTMLElement|null=null,dragAnchor='',dragBase=new Set<string>();
  function openTileActions(entry:Entry,origin:HTMLElement){menu=null;actionEntry=entry;actionOrigin=origin;actionSheet=true;}
  function dragSelect(phase:'start'|'move'|'end',entry:Entry,point:{x:number;y:number}){
    if(phase==='start'){if(!selectionIds.has(entry.id))return;dragAnchor=entry.id;dragBase=loadedSelection();dragBase.delete(entry.id);selecting=true;menu=null;}
    if(!dragAnchor)return;
    if(phase==='end'){dragAnchor='';return;}
    const over=tileAt(point,'.media-card[data-entry-id]')?.dataset.entryId;
    const result=dragSelection(dragBase,selectionOrder,dragAnchor,over||dragAnchor,selectionLimit);
    clearSelectionFeedback();bulkSelected=result.selected;
    if(result.limited)selectionLimitToast(`You can select up to ${selectionLimit} files. Deselect a file to choose another.`);
  }
  function readRoute(){
    seriesPage='';
    albumId=null;phoneAlbum='';sharedLibrary=false;libraryShareId='';receivedShare=null;receivedDetail=null;
    if(/^\/recent\/?$/.test(location.pathname))history.replaceState(history.state,'',recentAddress(new URLSearchParams(location.search)));
    const params=new URLSearchParams(location.search), storageLocation=params.get('storage');
    const series=/^\/albums\/series(?:\/([0-9a-f-]{36}))?\/?$/.exec(location.pathname);
    const folder=/^\/library\/([0-9a-f-]{36})\/?$/.exec(location.pathname), album=/^\/albums\/([0-9a-f-]{36})\/?$/.exec(location.pathname), received=/^\/received\/([0-9a-f-]{36})\/?$/.exec(location.pathname), page=/^\/([a-z-]+)\/?$/.exec(location.pathname);
    if(location.pathname==='/billing'||location.pathname==='/billing/'){view='billing';parent=null;billingTransaction=/^txn_[a-z0-9]{26}$/.test(params.get('_ptxn')||'')?params.get('_ptxn')!:'';}
    else if(/^\/storage\/free-up-space\/?$/.test(location.pathname)){view='free-up-space';parent=null;}
    else if(series){view='albums';seriesPage=series[1]||'all';parent=null;}
    else if(album){view='albums';albumId=album[1];if(/^[0-9a-f-]{36}$/.test(params.get('series')||''))seriesPage=params.get('series')!;parent=null;receivedShare=null;}
    else if(/^\/albums\/phone\/?$/.test(location.pathname)){view='albums';parent=null;receivedShare=null;phoneAlbum=readPhoneAlbumFolder(params.get('folder'));}
    else if(received){view='received';parent=null;receivedShare=received[1];}
    else if(folder){view='files';parent=folder[1];receivedShare=null;locationId=storageLocation==='managed'?'':storageLocation||'root';libraryMode=readLibraryMode(params);if(libraryMode==='media'){libraryMode='files';params.set('mode','files');}}
    else if(/^\/shared\/?$/.test(location.pathname)){view=sharedSideOf(params)==='links'?'shares':'received';parent=null;receivedShare=null;}
    else if(location.pathname==='/'||location.pathname==='/library'||location.pathname==='/library/'){view='files';parent=null;locationId=storageLocation==='all'?'all':storageLocation==='managed'?'':storageLocation||'root';libraryMode=readLibraryMode(params);}
    else if(page&&pageViews.has(page[1] as View)){view=page[1]==='connectors'?'storage':page[1] as View;albumId=null;parent=null;receivedShare=null;}
    else{view='files';parent=null;}
    if(!series&&(view==='files'||view==='albums')&&/^[0-9a-f-]{36}$/.test(params.get('share')||''))receivedShare=params.get('share');
    // Device backup's On this phone tab was retired: its phone folders are phone albums on Albums now.
    if(view==='device-backup'&&params.get('tab')==='phone'||view==='files'&&storageLocation==='device'&&!params.get('share')){view='albums';albumId=null;parent=null;locationId='root';history.replaceState(history.state,'','/albums');}
    if(view==='files'){sharedLibrary=!!receivedShare||params.get('household')==='1';libraryShareId=receivedShare||params.get('folderShare')||'';}
    if(view==='albums'){if(!receivedShare)albumListState=readAlbumViewState(params,false,albumId||phoneAlbum?'list.':'');albumMediaState=readAlbumViewState(params,true);}
    if(view==='shares')shareState=readSharedLinksViewState(params);
    ({backup:backupFrom,cleanup:cleanupFrom}=readBackupOrigins(view,params));
    q=params.get('q')||'';if(view==='search')searchState=readSearchViewState(params);
    if(view==='files'){const state=readLibraryViewState(params);librarySort=state.sort;libraryDirection=state.direction;libraryGrouping=state.grouping;libraryFavourite=state.favourite;libraryTag=state.tag;libraryFrom=state.from;libraryTo=state.to;takenFrom=state.takenFrom||'';takenTo=state.takenTo||'';libraryName=state.name;phoneShow=readPhoneShow(params.get('show'),phoneOnly);libraryFileType=supportsFileType(state.fileType,libraryMode==='files'?'all':libraryMode)?state.fileType:'';grid=state.grid;if(libraryMode==='files')fileGrid=grid;else if(libraryMode==='documents')documentGrid=grid;}
  }
  function route(){const path=view==='free-up-space'?'/storage/free-up-space':view==='albums'&&albumId?`/albums/${albumId}`:view==='albums'&&seriesPage?'/albums/series'+(seriesPage==='all'?'':'/'+seriesPage):view==='albums'&&phoneAlbum?'/albums/phone':view==='received'&&receivedShare?`/received/${receivedShare}`:view==='files'?(parent?`/library/${parent}`:'/library'):`/${view}`;const params=new URLSearchParams();writeBackupOrigins(view,{backup:backupFrom,cleanup:cleanupFrom},params);if(view==='free-up-space'){const scope=new URLSearchParams(location.search).get('location');if(scope==='managed'||/^[a-f0-9-]{36}$/.test(scope||''))params.set('location',scope!);}if(receivedShare&&(view==='files'||view==='albums'))params.set('share',receivedShare);if(view==='files'&&!receivedShare&&locationId!=='root')params.set('storage',locationId==='all'?'all':locationId||'managed');if(view==='files'&&sharedLibrary&&!receivedShare){params.set('household','1');if(libraryShareId)params.set('folderShare',libraryShareId);}if(q.trim())params.set('q',q.trim());else if(view==='files'&&libraryMode!=='media')params.set('mode',libraryMode);if(view==='files'){writeLibraryViewState(params,{sort:librarySort,direction:libraryDirection,grouping:libraryGrouping,favourite:libraryFavourite,tag:libraryTag,from:libraryFrom,to:libraryTo,...(libraryMode==='media'?{takenFrom,takenTo}:{}),name:libraryName,fileType:libraryFileType,grid});if(libraryMode==='media'&&phoneShow!=='all')params.set('show',phoneShow);}if(view==='albums'){if(seriesPage&&!albumId)return path;if(seriesPage)params.set('series',seriesPage);if(phoneAlbum&&!albumId)params.set('folder',phoneAlbum);if(!receivedShare)writeAlbumViewState(params,albumListState,false,albumId||phoneAlbum?'list.':'');if(albumId)writeAlbumViewState(params,albumMediaState,true);}if(view==='shares')writeSharedLinksViewState(params,shareState);if(view==='search')writeSearchViewState(params,searchState);if(view==='shares'||(view==='received'&&!receivedShare))return sharedAddress(view==='shares'?'links':'received',params);return path+(params.size?'?'+params:'');}
  function navigationScope(){return JSON.stringify([user?.id||'',spaceId]);}
  function writeRoute(replace=false,tabEntry=false){const next=route(),changed=location.pathname+location.search!==next,push=changed&&!replace;history[push?'pushState':'replaceState'](navigationHistoryState(history.state,navigationScope(),push,push&&tabEntry),'',next);analyticsNavigation();}
  async function changeLibraryControls(kind:'sort'|'group'|'filter'){await tick();clearSelection();writeRoute(true);if(kind!=='group')await refresh();}
  function clearLibraryFilters(){phoneShow='all';libraryFavourite=false;libraryTag='';libraryFrom='';libraryTo='';takenFrom='';takenTo='';libraryName='';libraryFileType='';void changeLibraryControls('filter');}
  async function refresh() {
    const request=++listRequest;loading=true;loadAction='refresh';loadError='';snapshotAt=0;
    if(view==='config'&&!user?.isSuperadmin){view='files';writeRoute(true);}
    if(view==='billing'&&(authProvider!=='magic'||Capacitor.isNativePlatform())){view='account';billingTransaction='';writeRoute(true);}
    if(view==='free-up-space'){loading=false;void ownApi('/storage').then(next=>{if(request===listRequest)storage=next;}).catch(()=>{});return;}
    if(view==='config'||view==='billing'||view==='device-cleanup'){loading=false;return;}
    if(view==='you'){loading=false;void api('/notifications?limit=1').then(next=>{if(request===listRequest)unread=next.unread;}).catch(()=>{});return;}
    if(view==='shares'){
      loading=false;
      void allPages('/connectors','connectors').then(next=>{if(request===listRequest)connections=next;}).catch(()=>{});
      void api('/storage').then(next=>{if(request===listRequest)storage=next;}).catch(()=>{});
      void api('/batches').then(next=>{if(request===listRequest)setBatches(next.batches);}).catch(()=>{});
      void Promise.all([api('/uploads'),api('/notifications?limit=1')]).then(([uploads,notifications])=>{if(request===listRequest){loadBrowserUploadIds();recoverable=uploads.uploads;unread=notifications.unread;}}).catch(()=>{});
      return;
    }
    const snapshotKey=JSON.stringify([view,view==='files'?libraryMode:null,locationId,parent,q,spaceId,librarySort,libraryDirection,libraryFavourite,libraryTag,libraryFrom,libraryTo,libraryName,...(libraryMode==='media'&&(takenFrom||takenTo)?[takenFrom,takenTo]:[]),...(libraryFileType?[libraryFileType]:[])]);
    if(!online){const cached=user?readSnapshot(user.id,snapshotKey):null;entries=cached?.entries||[];breadcrumbs=cached?.breadcrumbs||[];snapshotAt=cached?.saved||0;nextCursor=null;loading=false;return;}

    try {
      if(receivedShare){
        const share=receivedShare,resource=view==='files'?parent:view==='albums'?albumId:null,params=new URLSearchParams();
        if(resource)params.set('entry',resource);
        if(view==='files')sharedListingParams().forEach((value,key)=>params.set(key,value));
        receivedDetail=null;
        const detail=await api('/received/'+share+(params.size?'?'+params:'')) as ReceivedDetail;
        if(request!==listRequest)return;
        if(view==='albums'&&detail.type!=='album')throw Error('This share does not open an album.');
        if(view==='files'&&detail.type!=='folder')throw Error('This share does not open a folder.');
        receivedDetail=detail;breadcrumbs=detail.breadcrumbs;sharedOwner=detail.person||null;
        if(detail.type==='folder'){view='files';parent=detail.id;if(libraryMode==='media')libraryMode='files';sharedLibrary=true;libraryShareId=share;entries=(detail.entries||[]).map(fromReceivedEntry);nextCursor=detail.nextCursor;}
        else if(detail.type==='album'){entries=[];nextCursor=null;if(view!=='albums'||albumId!==detail.id)albumMediaState=readAlbumViewState(new URLSearchParams(),true);view='albums';albumId=detail.id;parent=null;sharedLibrary=false;libraryShareId='';sharedOwner=null;}
        else {entries=[];nextCursor=null;}
        writeRoute(true);return;
      }
      if(view==='received'){entries=[];breadcrumbs=[];return;}
      const [connectors,sharedFolders]=await Promise.all([allPages('/connectors'+(view==='storage'&&user?.role==='ADMIN'?'?manage=1':''),'connectors'),view==='files'&&!spaceId?allPages('/library-shares','folders').then(sharedLibraryOwners):Promise.resolve([])]);
      const locations={connectors};
      if(request!==listRequest)return;libraryShares=sharedFolders;
      connections=locations.connectors;
      if(locationId&&locationId!=='all'&&locationId!=='root'&&!connectors.some(c=>c.id===locationId)&&!libraryShares.some(share=>share.location.id===locationId)){locationId='root';parent=null;sharedLibrary=false;libraryShareId='';if(view==='files')writeRoute(true);}
      const listingView=view==='files'&&libraryMode==='documents'?'documents':view==='files'&&libraryMode==='media'&&!q?'media':view;
      const params=libraryFilterParams(new URLSearchParams({sort:librarySort,direction:libraryDirection,view:listingView,connector:listingConnector(),...(parent?{parent}:{}),...(q.trim()?{q:q.trim()}:{})}));
      loadLibraryMonths(params);
      const skipOwned=view==='files'&&(sharedLibrary||(!connections.some(c=>c.id===locationId)&&libraryShares.some(share=>share.location.id===locationId)&&!!locationId&&!['root','all'].includes(locationId)));
      const [listing,usage,batchData]=await Promise.all([libraryFeedView?api('/library-feed?'+params):skipOwned?Promise.resolve({entries:[],breadcrumbs:[],nextCursor:null,limit:100}):api('/entries?'+params),api('/storage'),api('/batches')]);
      if(request!==listRequest)return;
      let sharedBreadcrumbs:{id:string;name:string}[]=[];
      if(sharedLibrary&&libraryShareId&&parent){const detail=await api('/library-shares?'+new URLSearchParams({entry:parent}));if(request!==listRequest)return;sharedBreadcrumbs=detail.folders[0]?.path||[];if(detail.folders[0]){libraryShareId=detail.folders[0].id;writeRoute(true);}if(!sharedBreadcrumbs.length)throw Error('Folder access changed. Return to Library to refresh your access.');}
      if(request!==listRequest)return;
      let receivedListing:any=null;if(sharedLibrary&&libraryShareId&&parent){const receivedParams=sharedListingParams();receivedParams.set('entry',parent);receivedListing=await api('/received/'+libraryShareId+'?'+receivedParams);if(request!==listRequest)return;sharedOwner=receivedListing.person||null;}else sharedOwner=null;
      nextCursor=receivedListing?receivedListing.nextCursor:listing.nextCursor;entries=receivedListing?receivedListing.entries.map(fromReceivedEntry):listing.entries;if(!libraryFeedView&&!receivedListing&&view==='files'&&!q&&!libraryShareId){const mounted=sharedLibraryFolders(libraryShares,locationId,parent);entries=[...entries,...mounted.filter(item=>!entries.some(entry=>entry.id===item.id))];}clearSelectionFeedback();breadcrumbs=listing.breadcrumbs;if(sharedLibrary){const mount=libraryShares.find(share=>share.id===libraryShareId)||libraryShares.find(share=>share.path.some(item=>item.id===parent));if(mount){const index=mount.path.findIndex(item=>item.id===parent);breadcrumbs=libraryShareId?sharedBreadcrumbs:mount.path.slice(0,index+1);}else{entries=[];loadError='Folder access changed. Return to Library to refresh your access.';}} limit=receivedListing?.limit||listing.limit; storage=usage; connections=locations.connectors; setBatches(batchData.batches);if(user&&view==='files'){saveSnapshot(user.id,snapshotKey,entries,breadcrumbs);if(libraryMode!=='media')void loadPinned();}
      void Promise.all([api('/uploads'),api('/notifications?limit=1')]).then(([uploads,notifications])=>{if(request===listRequest){loadBrowserUploadIds();recoverable=uploads.uploads;unread=notifications.unread;}}).catch(()=>{/* These badges must not hold up the Library. */});
    } catch(e) {if(request===listRequest)loadError=(e as Error).message;} finally {if(request===listRequest){loading=false;wakeActivity();}}
  }
  async function loadMore(size?:number){if(!nextCursor||loading)return;loading=true;loadAction='more';loadError='';const request=listRequest;try{if(sharedLibrary&&libraryShareId&&parent){const params=sharedListingParams();params.set('entry',parent);params.set('cursor',nextCursor);const result=await api('/received/'+libraryShareId+'?'+params);if(request===listRequest){entries=[...entries,...result.entries.map(fromReceivedEntry)];nextCursor=result.nextCursor;}return;}const listingView=view==='files'&&libraryMode==='documents'?'documents':view==='files'&&libraryMode==='media'&&!q?'media':view;const params=libraryFilterParams(new URLSearchParams({sort:librarySort,direction:libraryDirection,view:listingView,connector:listingConnector(),cursor:nextCursor,...(parent?{parent}:{}),...(q.trim()?{q:q.trim()}:{})}));if(size)params.set('limit',String(size));const result=await api((libraryFeedView?'/library-feed?':'/entries?')+params);if(request===listRequest){entries=[...entries,...result.entries];nextCursor=result.nextCursor;}}catch(e){if(request===listRequest)loadError=(e as Error).message;}finally{if(request===listRequest)loading=false;}}
  /** The Android home is Photos at the top level with no filters (see shell-routes). */
  // A signed-out visit to a deep link (a notification opens /inbox) is remembered and restored after sign-in.
  function bounceToLogin(){rememberSignInReturn(location.pathname);history.replaceState(null,'','/login');}
  function landAfterSignIn(native=false){const home=location.pathname==='/'||location.pathname==='/login',back=takeSignInReturn();if(back&&home&&back.startsWith('/a/')){location.assign(back);return;}if(back&&home){history.replaceState(null,'',back);readRoute();return;}if(Capacitor.isNativePlatform()&&(native||home))openNativeHome();}
  function openNativeHome(){seriesPage='';clearSelection();view='files';albumId=null;parent=null;locationId='root';libraryMode='media';receivedShare=null;sharedLibrary=false;libraryShareId='';q='';libraryFavourite=false;libraryTag='';libraryFrom='';libraryTo='';takenFrom='';takenTo='';libraryName='';libraryFileType='';librarySort='created';libraryDirection='desc';libraryGrouping='month';grid=true;sidebar=false;sidebarExpanded=false;menu=null;}
  async function reconnect(){const data=await api('/auth/status');online=true;user=data.user;setup=data.setupRequired;setupKeyHelp=data.setupKeyHelp||'';adminResetOffered=data.adminReset===true;authProvider=data.authProvider||'native';signupEnabled=!!data.signupEnabled;turnstileSiteKey=data.turnstileSiteKey||'';if(user){readRoute();landAfterSignIn();writeRoute(true);await refresh();}else clearSnapshots();}
  $: if(ready)setAnalyticsUser(user?.id||null);
  // Light status-bar icons over the teal shell (public and guest pages have its arched header too);
  // dark icons on the light sign-in pages.
  $: if(ready)setNativeSystemBars(publicToken||guestId||folderGuestId||!!user&&!user.mustChangePassword&&user.onboardingComplete!==false?'shell':'light');
  onMount(()=>{
    const card=new URLSearchParams(location.search).get('studio');
    if(card&&/^[0-9a-f-]{36}$/.test(card)){studioId=card;ready=true;return;}
    eventEntry=eventRoute(location.search);
    if(eventEntry){ready=true;return;}
    restoreNavigationHistory();
    const stopAnalytics=initAnalytics('app',Capacitor.isNativePlatform()?'android':'web'),stopAnalyticsChoice=mountAnalyticsConsent();
    let backupSummary=backupAnalyticsSummary(),backupAnalyticsUser='',lastQueue='',queueRefresh:ReturnType<typeof setTimeout>|undefined;
    const stopBackupAnalytics=listenNativeSyncStatus(status=>{
      pausedDevice=status.enrolled&&!status.stopped&&status.settings.paused&&status.origin===location.origin?status.deviceSessionId||'':'';
      const queue=[status.counts.queued,status.counts.active,status.counts.complete,status.counts.waiting].join(':');
      if(lastQueue!==queue){const first=!lastQueue;lastQueue=queue;wakeActivity();
        // An upload that queued or finished moves a phone tile's mark (phone → checking → both).
        // A long backup changes the counts per file, so the phone is re-read at most every 3 seconds.
        if(!first&&!queueRefresh)queueRefresh=setTimeout(()=>{queueRefresh=undefined;void phoneTimeline.refresh();},3000);}
      if(!user||analyticsChoice()!=='allow'){backupSummary=backupAnalyticsSummary();backupAnalyticsUser='';return;}if(backupAnalyticsUser!==user.id){backupSummary=backupAnalyticsSummary();backupAnalyticsUser=user.id;}const summary=backupSummary(status.counts);if(summary)trackAnalytics('upload_batch_completed',summary);});
    let disposed=false,removeNativeBack:(()=>void)|undefined;
    let polling=false;
    async function pollPending(){
      const owner=activityOwner,request=listRequest;
      if(disposed||polling||!owner||document.hidden||loading)return;
      polling=true;
      try{
        const activity=await api('/uploads?library=pending') as {pending:PendingUpload[];latest:string|null};
        if(disposed||request!==listRequest||owner!==activityOwner||!Array.isArray(activity.pending))return;
        const previous=pendingActivity;
        if(previous?.owner===owner&&(previous.latest!==activity.latest||previous.pending.some(old=>!activity.pending.some(row=>row.id===old.id)))){
          // Keep the skeleton in place while replacing the loaded pages with confirmed entries.
          const params=libraryFilterParams(new URLSearchParams({sort:librarySort,direction:libraryDirection,view:libraryMode,connector:listingConnector(),...(parent?{parent}:{})}));
          const fresh:Entry[]=[];let cursor:string|null=null;
          do {
            if(cursor)params.set('cursor',cursor);
            const page=await api((libraryFeedView?'/library-feed?':'/entries?')+params);
            if(disposed||request!==listRequest||owner!==activityOwner||loading)return;
            fresh.push(...page.entries);cursor=page.nextCursor;
          }while(cursor&&fresh.length<entries.length);
          const mounted=!libraryFeedView?sharedLibraryFolders(libraryShares,locationId,parent):[];
          const gone=new Set(previous.pending.filter(old=>!activity.pending.some(row=>row.id===old.id)).map(row=>row.id));
          recoverable=recoverable.filter(upload=>!gone.has(upload.id));
          entries=[...fresh,...mounted.filter(item=>!fresh.some(e=>e.id===item.id))];nextCursor=cursor;
          monthsAt=0;loadLibraryMonths(params);
        }
        pendingActivity={owner,...activity};
      }catch{/* A transient poll failure must not replace the current Library. */}
      finally{polling=false;}
    }
    let activityTimer:ReturnType<typeof setTimeout>;
    function schedulePoll(delay:number){clearTimeout(activityTimer);if(!disposed&&activityOwner&&!document.hidden)activityTimer=setTimeout(runPoll,delay);}
    async function runPoll(){if(polling)return;await pollPending();schedulePoll(pendingActivity?.pending.length?2000:15000);}
    wakeActivity=()=>schedulePoll(0);
    document.addEventListener('visibilitychange',wakeActivity);
    applyNativeSystemBars();
    online=navigator.onLine;
    const update=()=>{online=navigator.onLine;if(online&&!user){void reconnect().catch(()=>{});return;}if(user){if(online)void api('/auth/status').then(data=>{if(!data.user){clearSnapshots();user=null;entries=[];preview=null;}else{user=data.user;void refresh();}}).catch(()=>{});else void refresh();}}; window.addEventListener('online',update); window.addEventListener('offline',update);
    const closeMenu=(event:PointerEvent)=>{const target=event.target;if(menu&&!(target instanceof Element&&target.closest('.row-menu,.item-action-sheet')))menu=null;};
    window.addEventListener('pointerdown',closeMenu);
    const prevent=(event:BeforeUnloadEvent)=>{if(collectionUploads.count||transfers.some(t=>['queued','uploading'].includes(t.status))){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',prevent);
    const albumLink=/^\/a\/([A-Za-z0-9_-]{43})\/?$/.exec(location.pathname),match=/^\/s\/([A-Za-z0-9_-]{43})\/?$/.exec(location.pathname),guest=/^\/guest\/([0-9a-f-]{36})\/?$/.exec(location.pathname),folderGuest=/^\/folder-guest\/([0-9a-f-]{36})\/?$/.exec(location.pathname);
    const pop=()=>{if(publicToken)return;clearSelection();readRoute();if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){writeRoute(true);void refresh();}else if(!user&&!receivedShare)bounceToLogin();};
    window.addEventListener('popstate',pop);
    // Closes the topmost thing over the page; the order matches what sits on top of what.
    const closeLayer=()=>{
      if(dismissPreviewBack())return;
      if(transfersOpen){transfersOpen=false;return;}
      if(addSheet){addSheet=false;return;}
      if(preview||publicPreview)return;
      if(modal){modal='';return;}
      if(sidebar){sidebar=false;return;}
      if(menu){menu=null;return;}
      if(locationPickerOpen){locationPickerOpen=false;return;}
      clearSelection();
    };
    // Android Back never walks browser history (that looped through every page visited): the
    // destination comes from the address alone, and each step replaces the current entry.
    const nativeBack=()=>{
      const inShell=!!user&&!user.mustChangePassword&&user.onboardingComplete!==false&&!publicToken&&!guestId&&!folderGuestId;
      const folderParent=view==='files'&&parent&&breadcrumbs.at(-1)?.id===parent?breadcrumbs.at(-2)?.id??null:null;
      const target=backTarget({pathname:location.pathname,search:location.search,layer:hasBackLayer()||transfersOpen||addSheet||!!preview||!!publicPreview||!!modal||sidebar||!!menu||locationPickerOpen,selecting:librarySelection,signedIn:inShell,folderParent});
      if(target.kind==='layer'){closeLayer();return;}
      if(target.kind==='exit'){void App.exitApp();return;}
      if(target.kind==='home')openNativeHome();
      else if(view==='albums'&&albumId&&!receivedShare&&target.path.startsWith('/albums')){closeAlbum();return;}
      else{history.replaceState(history.state,'',target.path);readRoute();}
      writeRoute(true);void refresh();void slidePage('back');
    };
    if(Capacitor.isNativePlatform())void App.addListener('backButton',nativeBack).then(handle=>{if(disposed)void handle.remove();else removeNativeBack=()=>void handle.remove();});
    const stopDeepLinks=listenNativeDeepLinks(path=>{history.replaceState(null,'',path);readRoute();if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){writeRoute(true);void refresh();}});
    const applyMagic=async(handoff:MagicHandoff)=>{history.replaceState(null,'',location.pathname+location.search);magicHandoff=null;magicSent=false;authError='';const verified=await api('/auth/magic/verify','POST',{token:handoff.token});user=verified.user;};
    const takeMagic=(raw:string)=>{const handoff=parseMagicHandoff(raw);if(!handoff)return null;if(shouldHandoffMagic(handoff)){magicHandoff=handoff;return 'handoff';}return handoff;};
    const stopMagic=listenMagicHandoff(handoff=>{void applyMagic(handoff).then(async()=>{const data=await api('/auth/status');user=data.user;setup=data.setupRequired;setupKeyHelp=data.setupKeyHelp||'';adminResetOffered=data.adminReset===true;authProvider=data.authProvider||'native';if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){landAfterSignIn();writeRoute(true);await refresh();}}).catch(e=>{authError=(e as Error).message;});});
    if(albumLink){albumLinkToken=albumLink[1];ready=true;}else if(match){publicToken=match[1];ready=true;}else if(guest){guestId=guest[1];ready=true;}else if(folderGuest){folderGuestId=folderGuest[1];ready=true;}
    else (async()=>{signupMode=location.pathname==='/signup';readRoute();const signupToken=new URLSearchParams(location.hash.slice(1)).get('signup');if(signupToken){history.replaceState(null,'',location.pathname+location.search);try{user=(await api('/auth/signup/verify','POST',{token:signupToken})).user;}catch(e){authError=(e as Error).message;}}else{const pending=takeMagic(location.hash);if(pending&&pending!=='handoff'){try{await applyMagic(pending);}catch(e){authError=(e as Error).message;}}else if(pending==='handoff')history.replaceState(null,'',location.pathname+location.search);}const data=await api('/auth/status');user=data.user;setup=data.setupRequired;setupKeyHelp=data.setupKeyHelp||'';adminResetOffered=data.adminReset===true;authProvider=data.authProvider||'native';signupEnabled=!!data.signupEnabled;turnstileSiteKey=data.turnstileSiteKey||'';if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){landAfterSignIn();writeRoute(true);if(view==='files')ready=true;await refresh();}else if(!user&&!receivedShare&&!(signupMode&&signupEnabled))bounceToLogin();if(!user)restoreCode();else resetCode();})().catch(e=>{authError=e.message;if(!receivedShare&&location.pathname!=='/signup')bounceToLogin();}).finally(()=>ready=true);
    return ()=>{clearTimeout(activityTimer);clearTimeout(queueRefresh);document.removeEventListener('visibilitychange',wakeActivity);pausedRequest++;stopBackupAnalytics();stopAnalytics();stopAnalyticsChoice();disposed=true;removeNativeBack?.();window.removeEventListener('online',update);window.removeEventListener('offline',update);window.removeEventListener('pointerdown',closeMenu);window.removeEventListener('beforeunload',prevent);window.removeEventListener('popstate',pop);stopDeepLinks();stopMagic();clearTimeout(toastTimer);clearTimeout(batchTimer);for(const transfer of transfers)if(transfer.previewUrl)URL.revokeObjectURL(transfer.previewUrl);};
  });
  async function login(event:SubmitEvent){event.preventDefault();busy=true;authError='';try{const data=await api('/auth/'+(setup?'setup':'login'),'POST',{email,password,setupToken});user=data.user;setup=false;password='';setupToken='';if(!user!.mustChangePassword){landAfterSignIn(true);writeRoute(true);await refresh();}}catch(e){authError=(e as Error).message;}finally{busy=false;}}
  async function passkeySignedIn(){newSpace=false;const data=await api('/auth/status');user=data.user;setup=data.setupRequired;setupKeyHelp=data.setupKeyHelp||'';adminResetOffered=data.adminReset===true;authProvider=data.authProvider||'native';resetCode();setAnalyticsUser(user?.id||null);if(user)trackAnalytics('signed_in');if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){landAfterSignIn(true);writeRoute(true);await refresh();}}
  async function requestCode(event?:SubmitEvent){event?.preventDefault();busy=true;authError='';newSpace=false;try{const requestedEmail=email.trim().toLowerCase();const turnstile=authProvider==='magic'&&turnstileSiteKey?await turnstileToken(turnstileSiteKey):'';const result=await api('/auth/code','POST',{email:requestedEmail,purpose:signupMode?'signup':'signin',...(turnstile?{turnstile}:{}),returnTo:receivedShare?`/received/${receivedShare}`:billingTransaction?`/billing?_ptxn=${billingTransaction}`:view==='billing'?'/billing':'/'});email=requestedEmail;codeChallenge=result.challenge;codeResendAt=Date.now()+result.resendAfter*1000;codeExpiresAt=Date.now()+result.expiresIn*1000;magicSent=true;saveCode();}catch(e){authError=(e as Error).message;}finally{busy=false;}}
  async function verifyCode(code:string){busy=true;authError='';try{const result=await api('/auth/code/verify','POST',{challenge:codeChallenge,code});user=result.user;newSpace=result.created===true;resetCode();setup=false;if(result.returnTo&&result.returnTo!=='/'){history.replaceState(null,'',result.returnTo);readRoute();}if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){landAfterSignIn();writeRoute(true);await refresh();}}catch(e){authError=(e as Error).message;}finally{busy=false;}}
  function saveCode(){try{sessionStorage.setItem('openbacky_email_code',JSON.stringify({challenge:codeChallenge,email,signup:signupMode,path:location.pathname+location.search,expires:codeExpiresAt,resendAt:codeResendAt}));}catch{/* Code entry still works when session storage is unavailable. */}}
  function restoreCode(){try{const saved=JSON.parse(sessionStorage.getItem('openbacky_email_code')||'null');if(!saved||saved.path!==location.pathname+location.search||saved.signup!==signupMode||typeof saved.challenge!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(saved.challenge)||typeof saved.email!=='string'||saved.email.length>254||!Number.isFinite(saved.expires)||saved.expires<=Date.now()||saved.expires>Date.now()+600_000||!Number.isFinite(saved.resendAt))return;email=saved.email;codeChallenge=saved.challenge;codeExpiresAt=saved.expires;codeResendAt=Math.min(saved.resendAt,Date.now()+60_000);magicSent=true;}catch{/* Ignore unavailable or malformed tab state. */}}
  function resetCode(){codeChallenge='';magicSent=false;authError='';try{sessionStorage.removeItem('openbacky_email_code');}catch{/* Nothing to clear. */}}
  async function reviewLogin(event:SubmitEvent){event.preventDefault();busy=true;authError='';try{const data=await api('/auth/review','POST',{email,password});user=data.user;password='';if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){landAfterSignIn(true);writeRoute(true);await refresh();}}catch(e){authError=(e as Error).message;}finally{busy=false;}}
  async function consumeMagicHere(){if(!magicHandoff)return;busy=true;authError='';try{history.replaceState(null,'',location.pathname+location.search);const verified=await api('/auth/magic/verify','POST',{token:magicHandoff.token});magicHandoff=null;user=verified.user;const data=await api('/auth/status');setup=data.setupRequired;setupKeyHelp=data.setupKeyHelp||'';adminResetOffered=data.adminReset===true;authProvider=data.authProvider||'native';if(user&&!user.mustChangePassword&&user.onboardingComplete!==false){landAfterSignIn(true);writeRoute(true);await refresh();}}catch(e){authError=(e as Error).message;}finally{busy=false;}}
// Sign out tears the whole session down, so one guarded run covers every Sign out button and a
// full-screen Backy says so while the phone, server and caches let go.
let signingOut=false;
async function logout(){if(signingOut)return;if(active||collectionUploads.count){toast('Finish or cancel your uploads before signing out.');return;}signingOut=true;let leaving=false;try{await signOutNativeDevice({keepBackup:true});const result=await api('/auth/logout','POST');await clearGoogleCredentialState();await clearSnapshots();if(result.redirectUrl){leaving=true;location.assign(result.redirectUrl);return;}resetCode();sidebar=false;sidebarExpanded=false;seriesPage='';user=null;nativeAutoConnectAttempted=false;unread=0;entries=[];clearTransfers();parent=null;q='';view='files';albumListState=readAlbumViewState(new URLSearchParams());albumMediaState=readAlbumViewState(new URLSearchParams(),true);albumCanAdd=false;locationId='root';connections=[];libraryShares=[];sharedLibrary=false;libraryShareId='';spaceId='';spaceEmail='';setSpace('');preview=null;takeSignInReturn();history.replaceState(null,'','/login');}catch(e){toast((e as Error).message);}finally{if(!leaving)signingOut=false;}}
  async function passwordChanged(next:User){user=next;toast('Password updated.');await refresh();}
  async function adminPasswordReset(){resetting=false;await passkeySignedIn();toast('Password updated.');}
  function profileChanged(next:User){user=next;toast('Profile updated.');}
  async function onboardingChanged(next:User){user=next;if(next.onboardingComplete===false)return;trackAnalytics('onboarding_completed');landAfterSignIn(true);writeRoute(true);await refresh();toast('Your space is ready.');}
  function browseSpace(id:string,email:string){if(active||collectionUploads.count){toast('Finish or cancel uploads before switching spaces.');return;}spaceId=id===user?.id?'':id;spaceEmail=spaceId?email:'';setSpace(spaceId);lastLibraryLocation=null;locationId='root';navigate('files');}
  /** Opens a file's own folder in Files, unfiltered, and pages until the file loads. Null when it has moved; undefined when the person navigated away first. */
  async function openFileFolder(entry:Pick<Entry,'id'|'parent'|'connector_id'>){spaceId='';spaceEmail='';setSpace('');receivedShare=null;receivedDetail=null;sharedLibrary=false;libraryShareId='';clearSelection();q='';libraryFavourite=false;libraryTag='';libraryFrom='';libraryTo='';takenFrom='';takenTo='';libraryName='';libraryFileType='';view='files';albumId=null;parent=entry.parent;locationId=entry.connector_id||'';libraryMode='files';writeRoute();await refresh();const here=()=>view==='files'&&parent===entry.parent&&locationId===(entry.connector_id||''),seen=new Set<string>();while(here()&&!entries.some(item=>item.id===entry.id)&&nextCursor&&!loadError&&!seen.has(nextCursor)){seen.add(nextCursor);await loadMore();}return here()?entries.find(item=>item.id===entry.id)??null:undefined;}
  async function reviewDuplicate(entry:Entry){const current=await openFileFolder(entry);if(current===undefined)return;if(current){selecting=true;bulkSelected=new Set([current.id]);toast('Review the selected copy before moving it to Trash.');}else toast('This file moved or is no longer in this folder. Scan again to review it.');}
  // Reveal in Files (album viewer): the file's folder opens with the file scrolled to, outlined and focused. Back returns to the album.
  let revealed={id:'',parent:null as string|null},revealTimer:ReturnType<typeof setTimeout>|undefined;
  async function revealInFiles(entry:Pick<Entry,'id'|'parent'|'connector_id'|'name'>){clearTimeout(revealTimer);revealed={id:'',parent:null};const current=await openFileFolder(entry);if(current===undefined)return;if(!current){toast('This file is no longer in that folder. It may have moved or gone to Trash.');return;}
    revealed={id:current.id,parent:entry.parent};await tick();const row=document.querySelector<HTMLElement>(`.file-row[data-entry-id="${CSS.escape(current.id)}"]`);row?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});row?.querySelector<HTMLElement>('.file-name')?.focus({preventScroll:true});toast('Showing '+current.name+' in its folder.');revealTimer=setTimeout(()=>revealed={id:'',parent:null},8000);}
  function openEntry(entry:Entry,origin?:HTMLElement|null){if((entry as LibraryFolder).householdShared){morphIntoFolder(origin,entry.name,()=>openHouseholdFolder(entry.id,entry.connector_id||''));return;}if(entry.kind==='folder'){if(sharedLibrary&&(libraryShareId||receivedShare)){morphIntoFolder(origin,entry.name,()=>openSharedChild(entry.id));return;}morphIntoFolder(origin,entry.name,()=>{locationId=entry.connector_id||'';navigate('files',entry.id);});}else if(entry.preview_kind)preview=entry;else if(itemAccess(entry).download)location.assign(resource(itemPaths(entry).download));}
  function previewIndex(items:TimelineSlot[],current:TimelineSlot){
    const exact=items.findIndex(item=>item.id===current.id);if(exact>=0)return exact;
    const copy=openBackyId(current),stored=copy?items.findIndex(item=>openBackyId(item)===copy):-1;if(stored>=0)return stored;
    const phone=current.phone||current.phoneCopy;
    return phone?items.findIndex(item=>{const other=item.phone||item.phoneCopy;return other?.id===phone.id&&other.revision===phone.revision;}):-1;
  }
  async function adjacentPreview(direction:-1|1,slideshow=false){
    const current=preview;if(!current)return;
    const neighbour=()=>{const list=slideshow?slideshowEntries:viewerEntries,index=previewIndex(list,current);return index<0?undefined:list[index+direction];};
    let next=neighbour();
    while(!next&&direction===1&&moreMedia&&preview===current){
      const before=mediaPagePosition();await loadMoreMedia();await tick();next=neighbour();if(before===mediaPagePosition())break;
    }
    if(next&&preview===current)preview=next;
  }
  function renamedPreview(id:string,name:string){
    if(preview?.id===id)preview.name=name;
    entries=entries.map(item=>item.id===id?{...item,name}:item);
    void refresh();
  }
  async function deletePreview(){const access=previewAccess;if(!preview||(!access.shareId&&spaceId&&spaceId!==user?.id)||(access.shareId&&!access.remove(preview as SharedEntry)))throw Error('This file cannot be removed from here.');if(access.shareId)await api('/received/'+access.shareId+'/items/'+preview.id,'DELETE');else await trashEntry(preview.id);const shared=!!access.shareId;preview=null;toast(shared?'Removed from the shared folder.':'Moved to trash. Share links have been revoked.');await refresh();}
  function navigate(next:View,folder:string|null=null,mode:LibraryMode='media',origin?:BackupOrigin,entry:'push'|'replace'|'tab'='push'){seriesPage='';if(next==='device-backup'&&(origin||view!=='device-cleanup'))backupFrom=origin??backupOrigin(view);if(next==='device-cleanup'){cleanupFrom=cleanupOrigin(view);if(view!=='device-backup')backupFrom='tab';}if(next==='received'||next==='free-up-space'){spaceId='';spaceEmail='';setSpace('');}receivedShare=null;receivedDetail=null;sharedLibrary=false;libraryShareId='';clearSelection();view=next;parent=folder;if(next==='files'&&!folder){locationId=lastLibraryLocation?.userId===user?.id&&lastLibraryLocation?.spaceId===spaceId?(lastLibraryLocation.id==='device'?'root':lastLibraryLocation.id):'root';libraryMode=mode;if(mode!=='media'){grid=mode==='documents'?documentGrid:fileGrid;if(!supportsFileType(libraryFileType,mode==='files'?'all':mode))libraryFileType='';}}else if(next==='files'&&libraryMode==='media')libraryMode='files';albumId=null;phoneAlbum='';if(next!=='received')receivedShare=null;q='';sidebar=false;menu=null;writeRoute(entry==='replace',entry==='tab');void refresh();if(next==='free-up-space')void tick().then(()=>{if(view===next)pageHeading?.focus();});}
  /**
   * Bottom-bar tabs. A tab change slides by bar order; tapping the open tab returns to its top.
   * Like Android's bottom navigation, tabs don't pile up history: leaving Photos adds one entry,
   * switching from one tab root to another replaces it, and returning to Photos steps back onto
   * Photos' own entry. From a page inside a tab (an album, a folder, search) a switch still pushes.
   */
  function tabEntry():'tab'|'replace'|'push'{
    if(tab==='photos')return 'tab';
    const tabRoot=view==='you'||(!!tab&&!parent&&!albumId&&!phoneAlbum&&!seriesPage&&!receivedShare&&view!=='device-cleanup'&&!(view==='device-backup'&&backupFrom!=='tab'));
    return tabRoot?'replace':'push';
  }
  function openTab(next:ShellTab){
    if(next===tab&&!parent&&!receivedShare&&!albumId&&!phoneAlbum&&!seriesPage){window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});return;}
    const direction=tabDirection(tab,next);
    if(next==='photos'&&isTabEntry(history.state,navigationScope())){clearSelection();history.back();void slidePage(direction);return;}
    const entry=tabEntry();
    next==='photos'?navigate('files',null,'media',undefined,entry):next==='files'?navigate('files',null,filesMode,undefined,entry):next==='albums'?navigate('albums',null,'media',undefined,entry):next==='shared'?navigate('received',null,'media',undefined,entry):navigate('device-backup',null,'media','tab',entry);
    void slidePage(direction);
  }
  function openYou(){if(view==='you')return;navigate('you',null,'media',undefined,tabEntry());void slidePage('forward');}
  async function openDestination(id:DestinationId){
    if(id==='library'){openTab('photos');return;}if(id==='files'){openTab('files');return;}if(id==='albums'){openTab('albums');return;}if(id==='received'){openTab('shared');return;}
    navigate((id==='devices'?'account':id) as View);void slidePage('forward');
    if(id==='devices'){await tick();document.getElementById('account-devices')?.scrollIntoView({block:'start'});}
  }
  // The page changes at once, so history and taps never wait; the new page then slides in by
  // direction with a spring (only transform and opacity; reduced motion keeps a short fade).
  let pageSpring:ElementSpring|undefined;
  async function slidePage(direction:'forward'|'back'|'sideways'){
    await tick();const main=document.querySelector<HTMLElement>('main.workspace');if(!main)return;
    if(pageSpring?.element!==main)pageSpring=new ElementSpring(main,{},'space');
    pageSpring.jump({x:direction==='forward'?28:direction==='back'?-28:0,scale:direction==='sideways'?.985:1,opacity:0});
    if(await pageSpring.to({x:0,scale:1,opacity:1}))pageSpring.clear();
  }
  function setSharedSide(side:'received'|'links'){if((side==='links')===(view==='shares'))return;navigate(side==='links'?'shares':'received',null,'media',undefined,'replace');}
  function sharedSideKey(event:KeyboardEvent){if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const side=event.key==='Home'?'received':event.key==='End'?'links':view==='shares'?'received':'links';setSharedSide(side);void tick().then(()=>document.getElementById('shared-tab-'+side)?.focus());}
  async function globalSearch(query:string){searchState=readSearchViewState(new URLSearchParams({q:query}));navigate('search');await tick();if(view==='search')pageHeading?.focus();}
  function openHouseholdFolder(id:string,storageId=locationId){clearSelection();view='files';parent=id;locationId=storageId;sharedLibrary=true;const mount=libraryShares.find(share=>share.path.some(item=>item.id===id)),path=mount?mount.path.slice(0,mount.path.findIndex(item=>item.id===id)+1).map(item=>item.id):[id];libraryShareId=libraryFolderAccess(libraryShares,path)?.id||'';libraryTag='';receivedShare=null;q='';writeRoute();void refresh();}
  function openSharedChild(id:string){if(receivedShare){parent=id;writeRoute();void refresh();return;}libraryShareId=libraryFolderAccess(libraryShares,[...breadcrumbs.map(crumb=>crumb.id),id])?.id||libraryShareId;parent=id;writeRoute();void refresh();}
  function openLibraryCrumb(id:string){if(receivedShare){parent=id;writeRoute();void refresh();return;}if(sharedLibrary){const index=breadcrumbs.findIndex(crumb=>crumb.id===id);libraryShareId=libraryFolderAccess(libraryShares,breadcrumbs.slice(0,index+1).map(crumb=>crumb.id))?.id||'';parent=id;writeRoute();void refresh();}else navigate('files',id);}
  function openSeries(id:string){
    ++listRequest;loading=false;loadError='';albumCanAdd=false;
    clearSelection();receivedShare=null;receivedDetail=null;sharedLibrary=false;libraryShareId='';albumId=null;phoneAlbum='';seriesPage=id;
    view='albums';parent=null;q='';writeRoute();window.scrollTo(0,0);
  }
  function openOuting(id:string,share:string|null){
    albumMediaState=readAlbumViewState(new URLSearchParams(),true);albumId=id;receivedShare=share;receivedDetail=null;
    writeRoute();if(share)void refresh();window.scrollTo(0,0);
  }
  function openAlbum(id:string|null){if(!id&&seriesPage){openSeries(seriesPage);return;}seriesPage='';if(receivedShare&&!id){closeReceived();return;}receivedShare=null;receivedDetail=null;sharedLibrary=false;libraryShareId='';view='albums';if(id!==albumId)albumMediaState=readAlbumViewState(new URLSearchParams(),true);albumCanAdd=false;albumId=id;phoneAlbum='';parent=null;q='';writeRoute();}
  function openPhoneAlbum(folder:string){const value=readPhoneAlbumFolder(folder);if(!value)return;receivedShare=null;receivedDetail=null;view='albums';albumId=null;phoneAlbum=value;parent=null;q='';writeRoute();void slidePage('forward');}
  function closePhoneAlbum(){phoneAlbum='';writeRoute();void slidePage('back');}
  function openReceived(id:string){seriesPage='';spaceId='';spaceEmail='';setSpace('');clearSelection();receivedDetail=null;sharedLibrary=false;libraryShareId='';view='received';receivedShare=id;parent=null;albumId=null;phoneAlbum='';q='';writeRoute();void refresh();}
  function closeReceived(){navigate('received');}
  function browseLocation(id:string){sharedLibrary=false;libraryShareId='';clearSelection();locationId=id;locationPickerOpen=false;parent=null;q='';sidebar=false;menu=null;if(view!=='files')view='files';writeRoute();void refresh();}
  function setLibraryMode(mode:LibraryMode){if(mode===libraryMode)return;if(libraryMode==='files')fileGrid=grid;else if(libraryMode==='documents')documentGrid=grid;clearSelection();libraryMode=mode;if(!supportsFileType(libraryFileType,mode==='files'?'all':mode))libraryFileType='';if(mode!=='media')grid=mode==='documents'?documentGrid:fileGrid;q='';menu=null;entries=[];nextCursor=null;writeRoute();void refresh();}
  function setLibraryLayout(value:boolean){grid=value;if(libraryMode==='documents')documentGrid=value;else fileGrid=value;writeRoute(true);}
  function libraryTabKey(event:KeyboardEvent){if(event.altKey||event.ctrlKey||event.metaKey)return;const count=libraryModes.length,index=Math.max(0,libraryModes.indexOf(libraryMode)),next=event.key==='ArrowRight'?libraryModes[(index+1)%count]:event.key==='ArrowLeft'?libraryModes[(index+count-1)%count]:event.key==='Home'?libraryModes[0]:event.key==='End'?libraryModes[count-1]:null;if(!next)return;event.preventDefault();setLibraryMode(next);document.getElementById('library-tab-'+next)?.focus();}
  async function loadDestinationFolders(){const request=++folderListRequest,next=await allPages('/folders?connector=all','folders');if(request===folderListRequest){folders=next;foldersLoaded=true;}}
  function createdDestinationFolder(folder:DestinationFolder){folderListRequest++;folders=[...folders.filter(item=>item.id!==folder.id),folder];void refresh();}
  async function openModal(type:typeof modal,entry:Entry|null=null){message='';menu=null;selected=entry;inputName=entry?.name||'';modalError='';if(type==='delete'){permanentDelete=false;deleteImpactReady=!!(entry?itemAccess(entry):access).shareId;}destination=entry?.parent||parent||'root:'+((locationId==='all'||locationId==='root'?'':locationId)||'managed');modal=type;if(type==='move'||type==='copy')void loadPinned();if(type==='move'||type==='copy'||(type==='folder'&&!parent)){try{await loadDestinationFolders();}catch(e){modalError=(e as Error).message;}}}
  function openAlbumPicker(entry:Entry){void openModal('album',entry);}
  function openBulkShare(){if(bulkItems.length===1){void openModal('share',bulkItems[0]);return;}modalError='';menu=null;selected=null;modal='bulk-share';}
  async function openBulk(type:'bulk-move'|'bulk-copy'|'album'|'bulk-album'|'bulk-download'|'bulk-delete'){modalError='';menu=null;selected=null;if(type==='bulk-delete'){permanentDelete=false;deleteImpactReady=bulkItems.every(entry=>!!itemAccess(entry).shareId);}modal=type==='bulk-delete'?'delete':type;if(type==='bulk-move'||type==='bulk-copy'){destination='root:managed';void loadPinned();try{await loadDestinationFolders();}catch(e){modalError=(e as Error).message;}}}
  function downloadFiles(items:Entry[]){for(const entry of items){const link=document.createElement('a');link.href=resource(itemPaths(entry).download);link.download=entry.name;link.hidden=true;document.body.append(link);link.click();link.remove();}}
  function rememberedUpload(){let raw:string|null=null;try{raw=localStorage.getItem(uploadPreferenceKey(user!.id));}catch{/* Unavailable storage remembers nothing. */}return readUploadPreference(raw,connections.map(connection=>connection.id),foldersLoaded?folders:undefined);}
  function rememberUpload(target:string|null,connector:string){try{localStorage.setItem(uploadPreferenceKey(user!.id),writeUploadPreference({connector,folder:target}));}catch{/* Uploads still work without the preference. */}}
  /** An open folder, then a Files location; otherwise the Photos order (storage chip, last destination, Uploads). */
  function defaultUploadDestination(){
    const destination=pageUploadDestination({view,q,parent,libraryMode,locationId,aggregateLocation},rememberedUpload());
    return destination===uploadsDestination&&foldersLoaded?findUploadsFolder(folders)?.id||destination:destination;
  }
  /** Turns the Uploads placeholder into the real folder, reusing one that exists and creating it once. */
  async function resolveUploadDestination(value:string){
    // A remembered folder needs its storage location, which comes from the folder list.
    if(value!==uploadsDestination&&!value.startsWith('root:')&&!knownFolders.some(folder=>folder.id===value)){try{await loadDestinationFolders();await tick();}catch{/* The upload falls back to openBacky storage, as before. */}}
    if(value!==uploadsDestination)return value;
    try{
      const folder=await ensureUploadsFolder(JSON.stringify([user?.id,spaceId]),{list:async()=>{await loadDestinationFolders();return folders;},create:async()=>(await api('/folders','POST',{name:uploadsFolderName,parent:null,connectorId:null})).entry});
      if(!folders.some(item=>item.id===folder.id)){folderListRequest++;folders=[...folders,folder];}
      return folder.id;
    }catch(e){toast('The Uploads folder could not be created. '+(e as Error).message);return null;}
  }
  // Files (Phase 5): pinned folders, the folder settings sheet, Move to folder and Add in a folder.
  // Pins and Keep out of Photos use the Phase 1 routes as they are (folder-preferences.ts).
  let pinnedFolders:PinnedFolder[]=[],pinnedFresh='',pinBusy=false,pinnedRequest=0,pinnedFor='';
  $: pinsAllowed=!!user&&canPin(user.id,spaceId);
  $: if(user&&pinnedFor!==user.id+':'+spaceId){pinnedFor=user.id+':'+spaceId;pinnedFolders=[];pinnedFresh='';}
  $: shownPinned=view==='files'&&libraryMode==='files'&&!parent&&!q&&!sharedLibrary&&!receivedShare&&pinsAllowed?pinnedForLocation(pinnedFolders,locationId):[];
  $: currentPinned=!!parent&&pinnedFolders.some(folder=>folder.id===parent);
  $: allStorage=(locationId==='root'||locationId==='all')&&libraryLocations.length>0;
  async function loadPinned(){if(!pinsAllowed||!online)return;const request=++pinnedRequest,owner=pinnedFor;try{const next=await listPinnedFolders();if(request===pinnedRequest&&owner===pinnedFor)pinnedFolders=next;}catch{/* Pins are a convenience; Files still lists every folder. */}}
  async function sharedLibraryOwners(shares:LibraryShare[]){if(!shares.length)return shares;try{return withShareOwners(shares,await allPages('/recipient-shares?direction=received','shares'));}catch{return shares;}}
  function pinStub(folder:FolderSubject&{parent?:string|null}):PinnedFolder{const share=folder.shared?libraryFolderAccess(libraryShares,[...breadcrumbs.map(crumb=>crumb.id),folder.id])||libraryShares.find(item=>item.id===libraryShareId):null;return{id:folder.id,name:folder.name,parent:folder.parent??null,connector_id:folder.connector_id,pinned:0,owner:folder.shared&&sharedOwner?sharedOwner as SharePerson:{id:user?.id||'',display_name:user?.displayName||null,username:user?.username||null},shared:folder.shared,libraryShare:share?{id:share.id,entryId:share.entryId,permission:share.permission,allowDownload:share.allowDownload}:null};}
  /** Pins at once (it springs into the Pinned row), then keeps the server's copy, or puts it back and says why. */
  async function setPinned(folder:FolderSubject&{parent?:string|null},on:boolean){
    if(!pinsAllowed||pinBusy)return;const before=pinnedFolders;pinBusy=true;
    try{
      if(on){pinnedFolders=withPinned(pinnedFolders,pinStub(folder));pinnedFresh=folder.id;const saved=await pinFolder(folder.id);pinnedFolders=withPinned(withoutPinned(pinnedFolders,folder.id),saved);toast(`Pinned “${folder.name}” to the top of Files.`);}
      else{pinnedFolders=withoutPinned(pinnedFolders,folder.id);await unpinFolder(folder.id);toast(`Unpinned “${folder.name}”.`);}
    }catch(e){pinnedFolders=before;toast((e as Error).message);}
    finally{pinBusy=false;}
  }
  /** The open folder as an entry, for the header's actions. */
  function currentFolderEntry():Entry{return {id:parent!,parent:breadcrumbs.at(-2)?.id||null,name:breadcrumbs.at(-1)?.name||'Folder',kind:'folder',size:0,mime:null,created:0,modified:0,connector_id:locationId&&locationId!=='root'&&locationId!=='all'?locationId:null};}
  function folderSubject(entry:Entry|null):FolderSubject{
    if(!entry){const owner=sharedLibrary?sharedOwner:null;return{id:parent!,name:breadcrumbs.at(-1)?.name||'Folder',connector_id:currentFolderEntry().connector_id,owner:sharedLibrary?owner?.id||null:spaceId||user?.id||null,shared:sharedLibrary,ownerName:owner?sharePerson(owner as SharePerson):undefined};}
    const shared=!!(entry as LibraryFolder).householdShared||!!entry.libraryShare||sharedLibrary,person=(entry as LibraryFolder).sharedBy||(sharedLibrary?sharedOwner:null);
    return{id:entry.id,name:entry.name,connector_id:entry.connector_id,owner:shared?person?.id||entry.owner||null:entry.owner||spaceId||user?.id||null,shared,ownerName:person?sharePerson(person as SharePerson):undefined};
  }
  // Stays mounted after its first use, so it can close with its own motion.
  let folderSheet=false,folderSheetUsed=false,folderSheetEntry:Entry|null=null,folderSheetOrigin:HTMLElement|null=null;
  $: folderSheetFolder=folderSheetUsed&&(folderSheetEntry||parent)?folderSubject(folderSheetEntry):null;
  function openFolderSettings(entry:Entry|null,origin:HTMLElement|null){menu=null;folderSheetEntry=entry;folderSheetOrigin=origin;folderSheetUsed=true;folderSheet=true;}
  function folderDescription(entry:Entry|null){
    const folder=entry as LibraryFolder|null,person=folder?.sharedBy||(sharedLibrary?sharedOwner:null),permission=folder?.sharedPermission||(sharedLibrary?libraryGrant?.permission:undefined);
    if(person)return['Shared by '+sharePerson(person as SharePerson),permission==='MANAGE'?'Can manage':permission==='CONTRIBUTE'?'Can contribute':'Can view'].join(' · ');
    const stats=folder?.folder_stats,count=stats?.total===undefined?'':stats.total===0?'Empty folder':stats.total.toLocaleString()+' item'+(stats.total===1?'':'s');
    return['Folder',count,detailLocation(folder||currentFolderEntry())].filter(Boolean).join(' · ');
  }
  function keptOut(id:string,state:KeepOutState){
    const flag=state.keepOutOfPhotos?1:0;
    folders=folders.map(folder=>folder.id===id?{...folder,keep_out_of_photos:flag}:folder);
    entries=entries.map(entry=>entry.id===id?{...entry,keep_out_of_photos:flag} as Entry:entry);
    pinnedFolders=pinnedFolders.map(folder=>folder.id===id?{...folder,keep_out_of_photos:flag}:folder);
    toast(state.keepOutOfPhotos?keepOutCopy.on:keepOutCopy.off);
  }
  /**
   * A folder tile grows into the folder page (a shared-element transition, or a fade where
   * the browser has none). The change itself is synchronous, so history and taps never wait.
   */
  function morphIntoFolder(origin:HTMLElement|null|undefined,name:string,go:()=>void){
    const tile=origin?.querySelector<HTMLElement>('.file-icon,.pinned-icon')||origin||null,crumbs=breadcrumbs;
    sharedTransition(async()=>{go();breadcrumbs=[...(parent&&crumbs.length?crumbs:[]),{id:parent!,name}];entries=[];nextCursor=null;await tick();},{direction:'forward',from:tile?{folder:tile}:{},to:()=>({folder:pageHeading}),root:document.querySelector('main.workspace')});
  }
  function openPinned(folder:PinnedFolder,card:HTMLElement){
    if(folder.shared&&folder.libraryShare){const share=folder.libraryShare;morphIntoFolder(card,folder.name,()=>{clearSelection();view='files';parent=folder.id;locationId=folder.connector_id||'';sharedLibrary=true;libraryShareId=share.id;libraryTag='';receivedShare=null;q='';writeRoute();void refresh();});return;}
    morphIntoFolder(card,folder.name,()=>{locationId=folder.connector_id||'';navigate('files',folder.id);});
  }
  $: moveKind=modal==='move'||modal==='bulk-move'?'move' as const:modal==='copy'||modal==='bulk-copy'?'copy' as const:null;
  $: movePinned=moveKind?moveDestinations(pinnedFolders,destinationFolders).pinned:[];
  const clipLength=(ms:number|null|undefined)=>{if(!ms||ms<0)return '';const total=Math.round(ms/1000);return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');};
  // `addSheet` (declared with the shell's blob) is the Files Add sheet.
  let filesDestination='',folderModalPath='';
  $: setRecentScope(user?.id||'');
  $: filesAddPath=filesDestination?destinationPath(filesDestination,{managedName,locations:photosLocations,folders:knownFolders}):'';
  $: filesAddKeptOut=!!filesDestination&&!filesDestination.startsWith('root:')&&filesDestination!==uploadsDestination&&keptOutOfPhotos(filesDestination,[...knownFolders,...folders]);
  /** Add in Files: uploads into the open folder (or the chosen storage), or creates a folder there. */
  function openFilesAdd(){
    message='';photosFoldersError='';filesDestination=defaultUploadDestination();addSheet=true;
    void nativePickedUploadReady().then(ready=>nativeUpload=ready);
    void loadDestinationFolders().catch(e=>{photosFoldersError=(e as Error).message;});
  }
  let photosAdd=false,photosDestination='',photosFoldersError='';
  $: photosLocations=[{id:'managed',name:managedName},...connections.map(connection=>({id:connection.id,name:connection.name}))];
  $: photosAddPath=photosDestination?destinationPath(photosDestination,{managedName,locations:photosLocations,folders:knownFolders}):'';
  $: photosAddKeptOut=photosDestination===uploadsDestination?keptOutOfPhotos(findUploadsFolder(folders)?.id||null,folders):!!photosDestination&&!photosDestination.startsWith('root:')&&keptOutOfPhotos(photosDestination,folders);
  function openPhotosAdd(){
    message='';photosFoldersError='';const initial=defaultUploadDestination();photosDestination=initial;photosAdd=true;
    void nativePickedUploadReady().then(ready=>nativeUpload=ready);
    void loadDestinationFolders().then(()=>{if(photosAdd&&photosDestination===initial)photosDestination=defaultUploadDestination();}).catch(e=>{photosFoldersError=(e as Error).message;});
  }
  /** On Android, Photos opens the phone's photo picker and Files its file picker. */
  async function choosePhotos(destination=photosDestination,picker:'photos'|'files'='photos'){
    if(!destination||uploadUnavailable)return;photosAdd=false;addSheet=false;
    if(nativeUpload){const resolved=await resolveUploadDestination(destination);if(!resolved)return;const {target,connector}=uploadTarget(resolved);rememberUpload(target,connector);void pickNativeUploads(target,connector,picker);return;}
    uploadDestination=destination;input.click();
  }
  let nativeUpload=false,stopPickedWatch:(()=>void)|undefined;
  onDestroy(()=>{stopPickedWatch?.();phoneTimeline.stop();phoneThumbnails.dispose();});
  function selectFiles(){if(uploadUnavailable)return;if(photosView)openPhotosAdd();else openFilesAdd();}
  async function pickNativeUploads(target:string|null,connector:string,picker:'photos'|'files'='files'){
    try{const result=await NativeSync.pickUploads({destination:{connectorId:connector||null,parentId:target},picker,...(picker==='photos'?{mimeTypes:['image/*','video/*']}:{})});
      if(result.code==='DEVICE_AUTH_REQUIRED'){nativeUpload=false;input.click();return;}
      message=pickedUploadMessage(result);if(result.accepted)watchPickedUploads();
    }catch(e){message=nativeCaughtMessage(e,'Those files could not be queued.');}
  }
  function watchPickedUploads(){stopPickedWatch?.();let completed=-1;stopPickedWatch=listenNativeSyncStatus(status=>{const {complete,queued,active,waiting}=status.counts;if(completed>=0&&complete>completed)void refresh();completed=complete;if(!queued&&!active&&!waiting){stopPickedWatch?.();stopPickedWatch=undefined;}});}
  function uploadTarget(value=uploadDestination){const root=value.startsWith('root:'),target=root?null:value,connector=root?(value.slice(5)==='managed'?'':value.slice(5)):knownFolders.find(folder=>folder.id===value)?.connector_id||'';return{target,connector};}
  // A card made from a Library photo uploads like any added photo: same destination, progress and retries.
  async function libraryCard(file:File){
    const place=destinationPath(defaultUploadDestination(),{managedName,locations:photosLocations,folders:knownFolders});
    if(!await selectedFiles([file]))throw Error('The card could not be added to your uploads. Try again.');
    return 'Saving your card to '+place+'.';
  }
  // Cards made in an album you cannot add to (including albums shared with you for viewing) go to
  // your own Photos, in its Uploads folder, never into the album or another person's space.
  async function ownPhotosCard(file:File){
    // Storage limits load with the Library; an album opened directly may not have them yet.
    if(storage.maxUpload<=0)storage=await ownApi('/storage');
    if(!await selectedFiles([file],uploadsDestination))throw Error('The card could not be added to your uploads. Try again.');
    return 'Saving your card to your Photos.';
  }
  async function selectedFiles(files:FileList|File[]|null,selectedDestination=''){if(!files?.length)return false;const list=Array.from(files),resolved=await resolveUploadDestination(selectedDestination||defaultUploadDestination());if(!resolved)return false;const {target,connector}=uploadTarget(resolved);rememberUpload(target,connector);enqueue(list,connector,target);return true;}
  function folderPath(folder:{id:string;parent:string|null;name:string}) {const names=[folder.name];let p=folder.parent;let depth=0;while(p&&depth++<folders.length){const f=folders.find(x=>x.id===p);if(!f)break;names.unshift(f.name);p=f.parent;}return names.join(' / ');}
  function detailDate(value:number){return new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});}
  function detailType(entry:Entry){return entry.kind==='folder'?'Folder':entry.mime||'File';}
  function detailLocation(entry:Entry){return entry.connector_id?libraryLocations.find(c=>c.id===entry.connector_id)?.name||'External storage':managedName;}
  async function submitModal(event?:SubmitEvent){event?.preventDefault();busy=true;modalError='';try{
    if(modal==='folder'){const root=destination.startsWith('root:'),result=await api('/folders','POST',{name:inputName,parent:root?null:destination,...(root?{connectorId:destination.slice(5)==='managed'?null:destination.slice(5)}:{})});folderListRequest++;folders=[...folders.filter(folder=>folder.id!==result.entry.id),result.entry];}
    if(modal==='rename'){if(access.shareId)await api('/received/'+access.shareId+'/items/'+selected!.id,'PATCH',{name:inputName});else await api('/entries/'+selected!.id,'PATCH',{name:inputName});}
    if(modal==='move'){const root=destination.startsWith('root:');await api('/entries/'+selected!.id,'PATCH',{parent:root?null:destination, ...(root?{connectorId:destination.slice(5)==='managed'?null:destination.slice(5)}:{})});}
    if(modal==='copy'){const root=destination.startsWith('root:');await api('/entries/'+selected!.id+'/copy','POST',{parent:root?null:destination, ...(root?{connectorId:destination.slice(5)==='managed'?null:destination.slice(5)}:{})});}
    if(modal==='delete'){
      if(!deleteImpactReady)return;
      if(phoneDelete){await submitPhoneDelete(phoneDelete);return;}
      const items:Entry[]=selected?[selected]:bulkItems;const permanent=permanentDelete&&!deleteSharedItems.length;
      const {owned,shared,failed,firstError}=await removeEntries(items,permanent);
      if(!owned&&!shared)throw Error(items.length===1?firstError:`None of the selected files could be removed. ${firstError}`);
      // Failed items stay selected; when everything went, leave selection mode so the bottom bar returns.
      if(!selected){bulkSelected=new Set(failed.map(entry=>entry.id));if(!failed.length)selecting=false;}
      const outcomes=[...(owned?[`${owned} ${owned===1?(items[0].kind==='folder'?'folder':'file'):'files'} ${permanent?'permanently deleted':'moved to Trash'}.`]:[]),...(shared?[`${shared} ${shared===1?'file':'files'} removed from shared folders.`]:[])];
      toast(outcomes.join(' ')+(failed.length?` ${failed.length} still selected because they could not be changed.`:''));modal='';if(selected?.kind==='folder'&&selected.id===parent&&!failed.length)navigate('files',breadcrumbs.at(-2)?.id||null);else await refresh();return;
    }
    if(modal==='bulk-move'||modal==='bulk-copy'){const root=destination.startsWith('root:');const result=await api('/batches','POST',{kind:modal==='bulk-copy'?'copy':'move',entryIds:bulkItems.map(entry=>entry.id),parent:root?null:destination,...(root?{connectorId:destination.slice(5)==='managed'?null:destination.slice(5)}:{})});showBatch(result.batch);clearSelection();modal='';toast(`${result.batch.total} ${result.batch.total===1?'file':'files'} queued to ${result.batch.kind}.`);return;}
    if(modal==='bulk-download'){downloadFiles(bulkItems);toast(`${bulkItems.length} ${bulkItems.length===1?'download':'downloads'} started.`);modal='';return;}
    toast(modal==='folder'?'Folder created.':'Changes saved.');modal='';await refresh();
  }catch(e){modalError=(e as Error).message;}finally{busy=false;}}
  // The header's "N unfinished" link opens the recovery banner's list and moves focus to it.
  function reviewRecoverable(){const banner=document.querySelector<HTMLElement>('.recover-banner');if(!banner)return;const details=banner.querySelector('details');if(details)details.open=true;banner.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});banner.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});}
  async function discardUpload(id:string){try{await api('/uploads/'+id,'DELETE');forgetBrowserUpload(id);recoverable=recoverable.filter(u=>u.id!==id);}catch(e){toast((e as Error).message);}}
  function enqueue(files:FileList|File[]|null,chosenLocation?:string,chosenParent?:string|null){if(!files)return;const target=chosenParent===undefined?(view==='files'&&!q?parent:null):chosenParent,uploadLocation=chosenLocation??(locationId==='all'||locationId==='root'?'':locationId);for(const file of Array.from(files)){const id=recoverable.find(u=>u.name===file.name&&u.size===file.size&&u.parent===target&&(u.connectorId||'')===uploadLocation)?.id||randomUuid();rememberBrowserUpload(id);transfers=[...transfers,{id,file,parent:target,connectorId:uploadLocation,spaceId,previewUrl:/^(image|video)\//.test(file.type)?URL.createObjectURL(file):undefined,progress:0,status:file.size>storage.maxUpload?'error':'queued',error:file.size>storage.maxUpload?'Exceeds the upload limit.':''}];}pump();}
  function clearTransfers(){for(const transfer of transfers)if(transfer.previewUrl)URL.revokeObjectURL(transfer.previewUrl);transfers=[];}
  function pump(){let free=2-transfers.filter(t=>t.status==='uploading').length;for(const transfer of transfers.filter(t=>t.status==='queued')){if(free--<=0)break;runUpload(transfer);}}
  function updateTransfer(id:string,patch:Partial<Transfer>){transfers=transfers.map(t=>t.id===id?{...t,...patch}:t);}
  function transferStatus(t:Transfer){if(t.status==='error')return t.error;if(t.status==='done')return bytes(t.file.size)+(t.replaced?' · Replaced':' · Uploaded');if(t.status==='cancelled')return'Cancelled';if(t.status==='queued')return t.parent?'Waiting · destination folder':'Waiting · All files';if(t.stage==='direct')return `${t.progress}% · Uploading directly to storage`;if(t.stage==='relay')return `${t.progress}% · Uploading through openBacky`;if(t.stage==='saving')return'Saving to cloud storage…';return'Preparing secure upload…';}
  let uploadBatchCompleted=0,uploadBatchFailed=0,uploadBatchRetried=0;
  function runUpload(t:Transfer){void runResumable(t);}
  async function runResumable(t:Transfer){
    let hadRetry=!!t.retried;const controller=new AbortController();updateTransfer(t.id,{status:'uploading',stage:'preparing',error:'',controller});
    mediaTrace(t.id,'upload_started',{bytes:t.file.size,kind:t.file.type.startsWith('video/')?'video':t.file.type.startsWith('image/')?'image':'other'});
    const request=async(path:string,method='GET',body?:BodyInit,headers:Record<string,string>={})=>{const started=performance.now(),send=()=>fetch('/api'+path+(path.includes('?')?'&':'?')+'space='+encodeURIComponent(t.spaceId),{method,headers:{'X-Openbacky':'1','X-Openbacky-Trace':t.id,...headers},body,signal:controller.signal}),response=method==='PATCH'?await fetchUploadChunk(send,{signal:controller.signal,onRetry:({attempt,delayMs,status})=>{hadRetry=true;mediaTrace(t.id,'upload_retry_scheduled',{attempt,delayMs,status:status||0});}}):await send(),value=await response.json();mediaTrace(t.id,path.endsWith('/complete')&&response.ok?'upload_committed':method==='PATCH'?'chunk_stored':'upload_session_ready',{requestMs:Math.round(performance.now()-started),status:response.status,...(method==='PATCH'?{offset:Number(value.offset||0)}:{})});if(!response.ok)throw Object.assign(Error(value.error),{canOverwrite:value.code==='FILE_EXISTS'&&value.canOverwrite});return value;};
    const sha=sha256Hex;
    try{
      let session=await request('/uploads','POST',JSON.stringify({id:t.id,name:t.file.name,size:t.file.size,mime:t.file.type,parent:t.parent,connectorId:t.connectorId||null,overwrite:!!t.overwrite}),{'Content-Type':'application/json'});
      wakeActivity();
      const resumeStarted=performance.now();for(const part of session.parts){if(await sha(t.file.slice(part.offset,part.offset+part.size))!==part.digest)throw Error('This is a different file. Reselect the original file to resume.');}mediaTrace(t.id,'upload_resume_verified',{hashMs:Math.round(performance.now()-resumeStarted)});
      while(session.offset<t.file.size){const chunk=t.file.slice(session.offset,Math.min(t.file.size,session.offset+session.partSize)),hashStarted=performance.now(),checksum=await sha(chunk);mediaTrace(t.id,'chunk_hashed',{hashMs:Math.round(performance.now()-hashStarted),bytes:chunk.size});session=await uploadPart(session,'/uploads',chunk,checksum,request,controller.signal,(event,detail)=>{mediaTrace(t.id,event,detail);if(event==='direct_upload_retry_scheduled')hadRetry=true;if(event==='direct_upload_started')updateTransfer(t.id,{stage:'direct'});if(event==='direct_upload_bypassed'||event==='direct_upload_fallback'||event==='relay_upload_started')updateTransfer(t.id,{stage:'relay'});});updateTransfer(t.id,{progress:Math.round(session.offset/t.file.size*100)});}
      updateTransfer(t.id,{stage:'saving'});const commitStarted=performance.now(),completed=await finishUpload('/uploads',t.id,{signal:controller.signal,fetcher:(_address,options)=>fetch(resource('/uploads/'+t.id+'/complete',t.spaceId),options)});mediaTrace(t.id,'upload_committed',{requestMs:Math.round(performance.now()-commitStarted),status:200});forgetBrowserUpload(t.id);uploadBatchCompleted++;if(hadRetry)uploadBatchRetried++;updateTransfer(t.id,{status:'done',progress:100,replaced:!!completed.replaced,controller:undefined});const refreshStarted=performance.now();monthsAt=0;await refresh();mediaTrace(t.id,'library_refreshed',{refreshMs:Math.round(performance.now()-refreshStarted)});/* Keep completion history until dismissed, including the static happy pose. */
    }catch(e){if(!controller.signal.aborted)uploadBatchFailed++;mediaTrace(t.id,controller.signal.aborted?'upload_paused':'upload_failed');updateTransfer(t.id,{status:controller.signal.aborted?'cancelled':'error',error:(e as Error).message,canOverwrite:!!(e as Error&{canOverwrite?:boolean}).canOverwrite,controller:undefined});}finally{pump();if(!transfers.some(item=>item.status==='queued'||item.status==='uploading')){if(uploadBatchCompleted||uploadBatchFailed)trackAnalytics('upload_batch_completed',{source:'browser',completed:uploadBatchCompleted,failed:uploadBatchFailed,retried:uploadBatchRetried});uploadBatchCompleted=0;uploadBatchFailed=0;uploadBatchRetried=0;}}
  }
  function cancel(t:Transfer){if(t.controller){t.controller.abort();return;}if(t.xhr)t.xhr.abort();else{updateTransfer(t.id,{status:'cancelled'});pump();}}
  function retry(t:Transfer,overwrite=false){updateTransfer(t.id,{status:'queued',stage:undefined,progress:0,error:'',retried:t.retried||t.status==='error',overwrite,canOverwrite:false});pump();}
  // Dropping files (Phase 9): Photos, Files and your own folders upload where Add would; the
  // target shows only for a drag that carries files, and every other page refuses the drop.
  let dropActive=false,dropPath='';const dropDepth=dragDepth(),dropRefusal=refusalNotice();
  // A folder shared with you drops into its own Add files to folder (the same share and permission).
  let folderUpload:CollectionUpload|undefined;
  $: dropState=dropDecision({view,albumPage:view==='albums'&&!!albumId,sharedLibrary,receivedShare:!!receivedShare,uploadUnavailable,online,busy:!!modal||!!preview||!!publicPreview,sharedFolderUpload:view==='files'&&!!access.shareId&&!!access.upload&&!!parent});
  function dragEnter(event:DragEvent){if(!carriesFiles(event.dataTransfer?.types))return;event.preventDefault();const refused=dropRefusal.enter(dropState);if(refused)toast(refused);if(dropDepth.enter()&&dropState.accept&&!dropActive){dropActive=true;dropPath=dropState.via==='shared-folder'?breadcrumbs.map(crumb=>crumb.name).join(' / ')||'this shared folder':destinationPath(defaultUploadDestination(),{managedName,locations:photosLocations,folders:knownFolders});}}
  function dragOver(event:DragEvent){if(!carriesFiles(event.dataTransfer?.types))return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect=dropState.accept?'copy':'none';}
  function dragLeave(event:DragEvent){if(!carriesFiles(event.dataTransfer?.types))return;if(!dropDepth.leave()){dropActive=false;dropRefusal.end();}}
  function drop(event:DragEvent){
    if(!carriesFiles(event.dataTransfer?.types))return;
    event.preventDefault();dropDepth.reset();dropActive=false;
    const refused=dropRefusal.drop(dropState);if(!dropState.accept){if(refused)toast(refused);return;}
    if(!event.dataTransfer)return;
    if(dropState.via==='shared-folder'){if(!folderUpload?.uploadFiles(Array.from(event.dataTransfer.files)))toast('Wait for the current upload to this folder to finish.');return;}
    selectedFiles(event.dataTransfer.files,defaultUploadDestination());
  }
  // App shortcuts (Phase 9): never from a field, with a modifier, or while a dialog is open.
  // A dialog still animating closed no longer holds the keyboard.
  let shortcutsOpen=false;const readShortcut=shortcutReader();
  let escapeInDialog=false;
  function appKeydown(event:KeyboardEvent){
    // Escape that closes a sheet or dialog never also clears the selection beneath it. The sheet
    // may already be closing by now, so the capture phase notes whether one was open.
    if(event.key==='Escape'&&librarySelection&&!modal&&!preview&&!menu&&!(event.target as HTMLElement)?.closest?.('[role="dialog"],.dropdown-panel')&&!escapeInDialog&&!openDialogs()){clearSelection();return;}
    if(!user||publicToken||guestId||folderGuestId)return;
    const action=readShortcut(event,!!preview||!!publicPreview||!!modal||openDialogs(true));
    if(!action)return;
    event.preventDefault();
    if(action.kind==='search')archiveSearch?.show();
    else if(action.kind==='help')shortcutsOpen=true;
    else if(action.kind==='tab')openTab(action.tab);
    else if(action.kind==='inbox')navigate('inbox');
    else if(action.kind==='you')openYou();
    else if(action.kind==='add'&&view==='files'&&!sharedLibrary&&!receivedShare&&!uploadUnavailable)selectFiles();
  }
  function photoSaved(item:Entry){monthsAt=0;toast('Saved '+item.name+' to Library.');void refresh();}
</script>

<!-- Back from a hosted sign-out can restore this page, still signing out, from the back/forward cache; the session is gone, so load it afresh. -->
<svelte:window onpageshow={event=>{if(event.persisted&&signingOut)location.reload();}} onkeydowncapture={event=>{if(event.key==='Escape')escapeInDialog=openDialogs();}} onkeydown={appKeydown} ondragenter={dragEnter} ondragover={dragOver} ondragleave={dragLeave} ondrop={drop}/>

<svelte:head><title>{studioId?'Photographer handoff':eventEntry?'Event collection':albumLinkToken?'Album':publicToken?'Shared file':user?title:'Your files'} · openBacky</title><meta name="description" content="A personal home for your files. Self-hosted, simple, and yours."/><meta property="og:image" content="/icons/brand/social-card-1200x630.png"/><meta property="og:image:width" content="1200"/><meta property="og:image:height" content="630"/></svelte:head>

{#snippet entryBrand()}<div class="brand auth-brand"><img class="brand-whale backy-mark" src="/icons/brand/whale-64.png" srcset="/icons/brand/whale-128.png 2x" alt="" width="64" height="64"/>open<span>Backy</span></div>{/snippet}
{#if signingOut}<div class="signing-out"><WhaleLoader text="Signing out"/></div>{/if}
{#if !ready}
  <WhaleLoader />
{:else if studioId}
  <StudioPhotographer base={'/studio/'+studioId}/>
{:else if eventEntry}
  <EventPage {...eventEntry}/>
{:else if albumLinkToken}
  <AlbumLinkPage token={albumLinkToken}/>
{:else if publicToken}
  <PublicShare token={publicToken}/>
{:else if guestId}
  <GuestAlbum inviteId={guestId}/>
{:else if folderGuestId}
  <GuestFolder inviteId={folderGuestId}/>
{:else if !online&&!user}
  <OfflineSnapshot onReconnect={reconnect}/>
{:else if !user}
  <main class="auth-shell auth-entry"><div class="auth-pane">{@render entryBrand()}<section class="auth-card">
    <h1>{magicHandoff?'Continue in openBacky':setup?'Create your account':resetting?'Reset administrator password':magicSent?'Check your email':reviewMode&&!signupMode?'Google Play review':authProvider==='magic'?'Welcome to openBacky':'Welcome back'}</h1>{#if !magicSent}<p class="auth-intro">{magicHandoff?magicSurface()==='android-browser'?'Tap below to sign in with the Android app.':'Open this email on your Android device to finish signing in.':setup?'Set up your server owner account.':resetting?'Use your server’s setup key to choose a new password.':reviewMode&&!signupMode?'Sign in with the review details provided in Play Console.':authProvider==='magic'?'Sign in, or create your private space. We’ll email you a code. No password needed.':'Sign in to your personal file space.'}</p>{/if}
    {#if authProvider==='magic'}
      {#if magicHandoff}{#if magicSurface()==='android-browser'}<a class="primary wide" href={androidAppMagicUrl(magicHandoff)}>Open in the Android app<ArrowUpRight size={18}/></a>{/if}<button class="secondary wide" disabled={busy} onclick={()=>void consumeMagicHere()}>{magicSurface()==='android-browser'?'Sign in in this browser':'Sign in on this computer instead'}</button>{#if authError}<div class="error" role="alert">{authError}</div>{/if}
      {:else if magicSent}{#key codeChallenge}<EmailCodeEntry {email} {busy} error={authError} resendAt={codeResendAt} onVerify={verifyCode} onResend={()=>requestCode()} onEmail={resetCode}><svelte:fragment slot="alternative"><GoogleSignIn bind:busy disabled={!online} onSignedIn={passkeySignedIn}/></svelte:fragment></EmailCodeEntry>{/key}
      {:else}<form aria-busy={busy} onsubmit={!signupMode&&reviewMode?reviewLogin:submitEmail}><label>Email<input name="email" type="email" inputmode="email" autocapitalize="none" spellcheck={false} bind:value={email} required autocomplete={reviewMode&&!signupMode?'username':'email'} placeholder="you@example.com" aria-describedby={emailHint?'email-typo-hint':undefined}/></label>{#if emailHint}<p class="auth-note warn" id="email-typo-hint" role="status">Did you mean <strong translate="no">{emailHint}</strong>? <button type="button" class="link-button" onclick={()=>email=emailHint}>Use this address</button></p>{/if}{#if reviewMode&&!signupMode}<label>Google Play review password<input name="password" type="password" bind:value={password} required minlength={12} maxlength={100} autocomplete="current-password" placeholder="Password from Play Console"/></label>{/if}{#if authError}<div class="error" role="alert">{authError}</div>{/if}<button class="primary wide" disabled={busy||!online||(!signupMode&&reviewMode&&password.length<12)} aria-busy={busy||undefined}>{#if busy}<BusyRing/>{/if}{busy?reviewMode&&!signupMode?'Signing in…':'Sending code…':reviewMode&&!signupMode?'Sign in for review':'Continue with email'}<ArrowUpRight size={18}/></button></form><p class="field-help">{reviewMode&&!signupMode?'Google Play reviewers can use the password provided in Play Console.':signupEnabled?'New here? The same code creates your space. Codes expire in 10 minutes.':'The code expires in 10 minutes and works once.'}</p>{/if}
    {:else if resetting}<AdminPasswordReset disabled={!online} onReset={adminPasswordReset} onCancel={()=>{resetting=false;authError='';}}/>
    {:else}<form onsubmit={login}>
      {#if setup}<label>Setup key<input bind:value={setupToken} required autocomplete="off" placeholder="Paste your SETUP_TOKEN value"/></label>{#if setupKeyHelp}<p class="field-help" role="alert">{setupKeyHelp}</p>{:else}<p class="field-help">Use the SETUP_TOKEN value set on your server. It works once, so you can remove it after this step.</p>{/if}{/if}
      <label>Email<input type="email" bind:value={email} required autocomplete="username" placeholder="you@example.com"/></label>
      <label>Password<input type="password" bind:value={password} required minlength={setup?12:1} maxlength={1024} autocomplete={setup?'new-password':'current-password'} placeholder={setup?'At least 12 characters':'Your password'}/></label>
      {#if authError}<div class="error" role="alert">{authError}</div>{/if}
      <button class="primary wide" disabled={busy||!online} aria-busy={busy||undefined}>{#if busy}<BusyRing/>{/if}{setup?'Create your space':'Sign in'}<ArrowUpRight size={18}/></button>
    </form>{#if !setup&&adminResetOffered}<p class="auth-help"><button type="button" class="link-button" onclick={()=>{resetting=true;authError='';}}>Forgot administrator password?</button></p>{/if}{/if}
    {#if authProvider==='magic'&&!setup&&!reviewMode&&!magicSent&&!magicHandoff}<GoogleSignIn bind:busy disabled={!online} onSignedIn={passkeySignedIn}/>{/if}
    {#if !setup&&!resetting&&!reviewMode&&!magicSent&&!magicHandoff}<PasskeySignIn bind:busy disabled={!online} onSignedIn={passkeySignedIn}/>{/if}
    {#if authProvider==='magic'&&!magicHandoff}<p class="auth-legal">By continuing you agree to the <a href="https://openbacky.com/terms/?from=app" target="_blank" rel="noopener noreferrer">Terms of Service</a> and the <a href="https://openbacky.com/privacy/?from=app" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</p>{/if}
    {#if authProvider==='magic'}<p class="auth-help">Need help signing in? <a href={signInHelpHref}>Email {supportEmail}</a></p>{/if}
    {#if !magicSent&&!magicHandoff}<ServerChoiceLink disabled={busy}/>{/if}
  </section></div><AuthArt/></main>
{:else if user.mustChangePassword}
  <main class="auth-shell auth-entry password-shell"><div class="auth-pane">{@render entryBrand()}<PasswordForm required onChanged={passwordChanged}/><button class="secondary wide" onclick={logout}>Sign out</button></div><AuthArt/></main>
{:else if user.onboardingComplete===false}
  <main class="auth-shell auth-entry onboarding-shell"><div class="auth-pane">{@render entryBrand()}<section class="auth-card onboarding-card"><p class="eyebrow">Your openBacky profile</p>{#if newSpace}<p class="auth-note" role="status">Your new space is ready for <strong translate="no">{user.email}</strong>.</p>{/if}<h1>Make this space yours</h1><p>Choose how your name appears to others. A photo is optional, and you can change it later.</p><ProfileForm {user} onboarding onChanged={onboardingChanged}/>{#if newSpace}<p class="field-help onboarding-wrong">Not what you meant? Sign out and use another email.</p>{/if}<button class="secondary wide" onclick={logout}>Sign out</button></section><p class="auth-foot">Your private files stay private until you choose to share them.</p></div><AuthArt/></main>
{:else}
  <div class="app-shell">

    {#snippet storageCard()}<span><HardDrive size={18}/><span>{storageBreakdownAvailable?managedName:'Storage usage'}</span><ChevronRight size={15}/></span>{#if storageBreakdownAvailable}<div class="meter"><i style:--fill={personalPercentage/100}></i></div><small><strong>{bytes(managedUsed)}</strong> of {bytes(storage.quota)} used in this space</small>{#if connections.length||connectedUsed>0}<small>{bytes(connectedUsed,'iec')} in your storage</small>{/if}{:else}<small>{bytes(storage.used)} across all locations</small>{/if}{/snippet}
    <AppNavigation bind:open={sidebar} bind:expanded={sidebarExpanded}>
      <ShellSidebar sections={sidebarGroups} active={sidebarActive} {unread} account={{name:user.displayName||user.email,image:hasAvatar(user)?'/api/avatars/'+user.id+'?v='+user.avatarVersion:undefined}} youActive={view==='you'} onSelect={openSidebarEntry} onYou={openYou} onHome={()=>openTab('photos')} onSignOut={logout} onShortcuts={()=>shortcutsOpen=true} onRefresh={$pageRefresh?()=>void $pageRefresh?.():undefined} storage={{open:()=>navigate('storage'),body:storageCard}}/>
    </AppNavigation>
    <div class="main-shell">
      <main class:albums-workspace={view==='albums'} class:library-workspace={view==='files'} class="workspace" id="workspace" tabindex="-1" aria-label="File workspace">
        {#if dropActive}<div class="drop-target" role="status"><div class="drop-target-card"><Upload size={28} aria-hidden="true"/><strong>Drop to upload</strong><small>Saving to {dropPath}</small></div></div>{/if}
        {#if view==='files'}
          <PullToRefresh {refresh} disabled={loading||!!modal||!!preview||!!menu||actionSheet||photosAdd||libraryControlsOpen||locationPickerOpen||librarySelection||transfersOpen}/>
        {/if}
        {#snippet libraryTabs()}<div class="library-tabs files-switch" role="tablist" aria-label="Files views">{#each libraryModes as mode}<button id={'library-tab-'+mode} role="tab" class:active={libraryMode===mode} aria-selected={libraryMode===mode} aria-controls="library-view-panel" tabindex={libraryMode===mode?0:-1} onkeydown={libraryTabKey} onclick={()=>setLibraryMode(mode)}>{#if mode==='media'}<Images size={18} aria-hidden="true"/>{:else if mode==='documents'}<FileText size={18} aria-hidden="true"/>{:else}<FolderOpen size={18} aria-hidden="true"/>{/if}<span>{libraryLabels[mode]}</span></button>{/each}</div>{/snippet}
        <!-- The album's cover as the header's hero background; decorative, since the title names the album. -->
        {#snippet albumBackdrop()}{#if albumHero}<span class="album-hero-cover" data-entry={albumHero.entryId}>{#key albumHero.entryId+':'+albumHero.focalX+':'+albumHero.focalY}<Thumbnail path={albumHero.path} kind={albumHero.kind} focalX={albumHero.focalX} focalY={albumHero.focalY} highQuality={albumHero.highQuality}/>{/key}</span>{/if}{#if heroFilm}{#key heroFilm.albumId+':'+heroFilm.revision}<AlbumFilmCover film={heroFilm} hero badge={false}/>{/key}{/if}{/snippet}
        {#snippet filmPlay()}{#if heroFilm}<a class="hero-film-play" href={highlightAddress(heroFilm.albumId)}><Play size={17} fill="currentColor" aria-hidden="true"/>Play highlight</a>{/if}{/snippet}
        <ArchedHeader backdrop={albumHero||heroFilm?albumBackdrop:undefined} backdropExtent={heroFilm?albumFilmHeroExtentCss:albumHeroExtentCss} heroAction={heroFilm?filmPlay:undefined} className={(view==='files'?'library-page-header ':'')+(view==='files'||view==='albums'?'has-global-search ':'')+(tab?'tab-header':youSection?'you-section-header':'')} bind:heading={pageHeading} title={view==='albums'&&albumId?(albumHeading?.id===albumId?albumHeading.title:'Album'):view==='albums'&&seriesPage?'Album series':view==='albums'&&phoneAlbum?'Phone album':view==='files'?(libraryMode==='media'&&!parent?'Photos':parent&&breadcrumbs.length?breadcrumbs.at(-1)!.name:'Files'):view==='received'&&receivedShare?(receivedDetail?.name||'Shared file'):view==='albums'&&albumListState.archived?'Archived albums':title} subtitle={pageSubtitle} detail={view==='albums'&&albumId&&albumHeading?.id===albumId?albumHeading.detail:''} aside={view==='albums'&&albumId&&albumHeading?.id===albumId?albumHeading.people||undefined:undefined} avatar={{name:user.displayName||user.email,image:hasAvatar(user)?'/api/avatars/'+user.id+'?v='+user.avatarVersion:undefined}} {unread} youActive={view==='you'} inboxActive={view==='inbox'} onYou={openYou} onInbox={()=>navigate('inbox')} onRefresh={$pageRefresh?()=>void $pageRefresh?.():undefined}>
          {#snippet leading()}{#if view==='albums'&&seriesPage}<button class="page-back icon-only" aria-label={albumId?'Back to series':seriesPage==='all'?'All albums':'All series'} onclick={()=>openSeries(albumId?seriesPage:seriesPage==='all'?'':'all')}><ArrowLeft size={23}/></button>{:else if receivedShare}<button class="page-back icon-only" aria-label="Back to Shared with me" title="Shared with me" onclick={closeReceived}><ArrowLeft size={23}/></button>{:else if view==='albums'&&albumId}<button class="page-back icon-only" aria-label="All albums" title="All albums" onclick={closeAlbum}><ArrowLeft size={23}/><span class="page-back-label" aria-hidden="true">Albums</span></button>{:else if view==='albums'&&phoneAlbum}<button class="page-back icon-only" aria-label="All albums" title="All albums" onclick={closePhoneAlbum}><ArrowLeft size={23}/><span class="page-back-label" aria-hidden="true">Albums</span></button>{/if}{#if view==='free-up-space'}<button class="page-back icon-only" aria-label="Back to Storage" onclick={()=>navigate('storage')}><ArrowLeft size={23}/></button>{/if}{#if view==='device-backup'||view==='device-cleanup'}{@const back=backupBack(view,view==='device-cleanup'?(cleanupFrom==='device-backup'?'tab':cleanupFrom):backupFrom)}{#if back}<button class="page-back icon-only" aria-label={back.label} onclick={()=>{navigate(back.to);void slidePage('back');}}><ArrowLeft size={23}/></button>{/if}{/if}{#if youSection&&view!=='free-up-space'}<button class="page-back icon-only you-back" aria-label="Back to You" onclick={()=>navigate('you')}><ArrowLeft size={23}/></button>{/if}{/snippet}
          {#if view==='files'&&!q&&wideHeader&&libraryMode!=='media'}{@render libraryTabs()}{/if}
          {#if view==='albums'&&!albumId&&!phoneAlbum&&!seriesPage&&!receivedShare&&!albumListState.archived}<div class="album-header-controls"><button class="primary album-create-header" onclick={()=>albumCreateRequest++}><Plus size={18}/>Create album</button></div>{/if}
          {#if view==='files'&&access.shareId&&access.upload&&parent}<div class="library-header-controls"><CollectionUpload bind:this={folderUpload} destination={{folderShareId:access.shareId,parent}} label="Add files to folder" onComplete={()=>refresh()}/></div>{/if}
          {#if view==='files'&&!sharedLibrary}<div class="library-header-controls"><div class="library-actions"><Dropdown bind:open={addMenu} label="Add to Library" onClose={()=>addMenu=false}><svelte:fragment slot="trigger"><button class="primary library-add" aria-haspopup="menu" aria-expanded={addMenu} disabled={uploadUnavailable&&createFolderDisabled} onclick={()=>addMenu=!addMenu}><Plus size={18}/>Add<ChevronDown size={15} aria-hidden="true"/></button></svelte:fragment><button disabled={uploadUnavailable} onclick={()=>{addMenu=false;selectFiles();}}><Upload size={16}/>Upload files</button><button class="library-new-folder" disabled={createFolderDisabled} onclick={()=>{addMenu=false;openModal('folder');}}><Folder size={16}/>New folder</button></Dropdown></div></div>{/if}
          <ArchiveSearch bind:this={archiveSearch} origin={searchButton} albumId={view==='albums'?albumId:null} onAlbum={openAlbum}/>
          {#if isNativeSyncAvailable()}{#key user.id}<DeviceCleanupHint userId={user.id} show={false} reviewing={view==='device-cleanup'} onReview={()=>navigate('device-cleanup')}/>{/key}{/if}
          {#snippet status()}{#key user?.id}<Transfers bind:open={transfersOpen} {online} uploads={transfers.map(t=>({id:t.id,name:t.file.name,mime:t.file.type,progress:t.progress,status:t.status,message:transferStatus(t),previewUrl:t.previewUrl,canOverwrite:t.canOverwrite}))} onCancel={id=>{const t=transfers.find(t=>t.id===id);if(t)cancel(t);}} onRetry={(id,replace)=>{const t=transfers.find(t=>t.id===id);if(t)retry(t,replace);}} onDismiss={clearTransfers} onBackup={()=>navigate('device-backup')}/>{/key}{#if visibleRecoverable.length}<button type="button" class="status-recover" aria-label={`Review ${visibleRecoverable.length} unfinished upload${visibleRecoverable.length===1?'':'s'}`} title={`Review ${visibleRecoverable.length} unfinished upload${visibleRecoverable.length===1?'':'s'}`} onclick={reviewRecoverable}><span class="status-recover-mark" aria-hidden="true"></span>{visibleRecoverable.length}<span class="status-recover-word">unfinished</span></button>{/if}{/snippet}
          <!-- The clear video above the title is also a tap target; the labelled pill under the title is the control. -->
          {#if heroFilm}<a class="hero-film-link" href={highlightAddress(heroFilm.albumId)} aria-hidden="true" tabindex="-1"></a>{/if}
        </ArchedHeader>
        {#if view!=='account'}{#key user.id}<PasskeyPrompt userId={user.id}/>{/key}{/if}
        <PwaStatus unsaved={active>0||collectionUploads.count>0||transfers.some(t=>t.status==='error')||collectionUploads.items.some(t=>t.status==='error')} showInstall={(view==='account'||view==='you')&&!Capacitor.isNativePlatform()}/>
        {#if release?.update&&(view==='you'||view==='account'||view==='users')}<UpdateNotice current={release.version} update={release.update}/>{/if}
        {#if receivedDetail&&receivedDetail.type!=='folder'}<SharedContext detail={receivedDetail}/>{/if}
        {#if (view==='received'&&!receivedShare)||view==='shares'}<div class="library-tabs shared-switch" role="tablist" aria-label="Shared views">{#each [['received','From others',UsersIcon],['links','Your links',Link2]] as const as [side,label,Icon] (side)}{@const chosen=(side==='links')===(view==='shares')}<button id={'shared-tab-'+side} role="tab" class:active={chosen} aria-selected={chosen} aria-controls="shared-view-panel" tabindex={chosen?0:-1} onkeydown={sharedSideKey} onclick={()=>setSharedSide(side)}><Icon size={18} aria-hidden="true"/><span>{label}</span></button>{/each}</div>{/if}
        {#if spaceId}<div class="space-banner"><span>Administrator access · {spaceEmail}</span><button onclick={()=>browseSpace(user!.id,user!.email)}>Return to my library</button></div>{/if}
        {#if !online}<OfflineBanner {snapshotAt}/>{/if}
        {#if view==='files'}{#if parent&&breadcrumbs.length}<div class="library-folder-context"><FolderHeader crumbs={breadcrumbs} homeLabel={receivedShare?'Shared with me':sharedLibrary?locationCrumb:'Home'} onHome={()=>receivedShare?closeReceived():browseLocation(locationId)} onCrumb={openLibraryCrumb} accessLabel={folderAccess.shareId?sharedRoleLabel+' access':''} pinned={currentPinned} canPin={pinsAllowed&&online} {pinBusy} onPin={on=>void setPinned({...folderSubject(null),parent:breadcrumbs.at(-2)?.id||null},on)} onSettings={origin=>openFolderSettings(null,origin)}/>{#if sharedLibrary&&sharedOwner}<SharedContext detail={{type:'folder',person:sharedOwner as SharePerson,permission:libraryGrant?.permission||'VIEW',allowDownload:!!libraryGrant?.allowDownload,expiresAt:receivedDetail?receivedDetail.expiresAt:libraryShares.find(share=>share.id===libraryShareId)?.expiresAt}}/>{/if}</div>{/if}{/if}
        {#if view==='files'}<div class="library-browse-tools">{#if view==='files'&&!q&&!wideHeader&&libraryMode!=='media'}{@render libraryTabs()}{/if}{#snippet viewOptions(chips?:Snippet,actions?:Snippet,count='')}<CollectionControls {chips} {actions} favouritePill={!chips} countLabel={count} triggerClass={actions?'photos-trigger':''} bind:open={libraryControlsOpen} bind:sort={librarySort} bind:direction={libraryDirection} bind:grouping={libraryGrouping} bind:favourite={libraryFavourite} bind:tag={libraryTag} bind:from={libraryFrom} bind:to={libraryTo} bind:takenFrom bind:takenTo captureDates={photosView} bind:name={libraryName} bind:fileType={libraryFileType} fileTypeScope={libraryMode==='files'?'all':libraryMode} showPhone={phoneReady} bind:phoneShow onPhoneShow={()=>{clearSelection();writeRoute(true);}} {phoneOnly} onPhoneOnly={shown=>{phoneOnly=shown;setPhoneOnlyShown(shown);phoneShow=readPhoneShow(phoneShow,shown);clearSelection();writeRoute(true);}} doneLabel="Done" tagsEnabled={access.tags} context={view==='files'&&libraryMode!=='media'?'files':'media'} onChange={kind=>void changeLibraryControls(kind)} onJumpToDate={view==='files'&&!q?origin=>timeline?.openJump(origin):null} showLayout={view==='files'&&libraryMode!=='media'}>{#snippet layoutControl()}<SegmentedControl label="Layout" options={[{value:'list',label:'List',icon:List},{value:'grid',label:'Grid',icon:LayoutGrid}]} value={grid?'grid':'list'} onChange={value=>setLibraryLayout(value==='grid')}/>{/snippet}</CollectionControls>{/snippet}{#snippet photoChips()}<div class="photos-chips" role="group" aria-label="Show in Photos">{#if view==='files'&&!sharedLibrary}<button class="secondary collection-action library-favourites" aria-pressed={libraryFavourite} title="Show favourites only" onclick={()=>{libraryFavourite=!libraryFavourite;void changeLibraryControls('filter');}}><Star size={16} aria-hidden="true"/>Favourites</button>{/if}{#if !sharedLibrary}<button class="secondary collection-action library-recent" aria-pressed={recentlyAdded} title="Newest additions first, by the date they were added" onclick={toggleRecentlyAdded}><Clock3 size={16} aria-hidden="true"/>Recently added</button>{/if}</div>{/snippet}{#snippet photoTools()}<span class="library-count">{photosCount}</span><button class="secondary collection-action library-select" aria-pressed={librarySelection} disabled={!librarySelection&&!timelineFiles.length} onclick={()=>{if(librarySelection)clearSelection();else selecting=true;}}>{#if librarySelection}<SquareCheck size={18} aria-hidden="true"/>Done{:else}<SquareDashed size={18} aria-hidden="true"/>Select{/if}</button>{/snippet}{#if photosView}<div class="library-collection-toolbar photos-toolbar">{#if view==='files'&&!sharedLibrary&&(libraryLocations.length||isNativeSyncAvailable())}<LibraryStoragePicker bind:open={locationPickerOpen} connections={libraryLocations} selected={locationId} {managedName} {managedFiles} totalFiles={storage.files} onSelect={browseLocation}/>{/if}{@render viewOptions(sharedLibrary?undefined:photoChips,photoTools,photosCount)}</div>{:else}<div class="library-collection-toolbar">{#if view==='files'&&!sharedLibrary&&(libraryLocations.length||isNativeSyncAvailable())}<LibraryStoragePicker bind:open={locationPickerOpen} connections={libraryLocations} selected={locationId} {managedName} {managedFiles} totalFiles={storage.files} onSelect={browseLocation}/>{/if}{#if view==='files'&&!sharedLibrary}<button class="secondary collection-action library-favourites" aria-pressed={libraryFavourite} title="Show favourites only" onclick={()=>{libraryFavourite=!libraryFavourite;void changeLibraryControls('filter');}}><Star size={16} aria-hidden="true"/>Favourites</button>{/if}<span class="library-count">{selectableFiles.length.toLocaleString()}{nextCursor?'+':''} {libraryMode==='documents'?'document':libraryMode==='media'?'item':'file'}{selectableFiles.length===1?'':'s'}</span><button class="secondary collection-action library-select" aria-pressed={librarySelection} disabled={!librarySelection&&!selectableFiles.length} onclick={()=>{if(librarySelection)clearSelection();else selecting=true;}}>{#if librarySelection}<SquareCheck size={18} aria-hidden="true"/>Done{:else}<SquareDashed size={18} aria-hidden="true"/>Select{/if}</button>{@render viewOptions()}</div>{/if}{#if view==='files'}<span class="library-update-status" role="status" aria-live="polite" aria-atomic="true">{#if loading&&entries.length}<RefreshCw size={13}/>{loadAction==='more'?'Loading more items…':'Updating library…'}{/if}</span>{/if}</div>{/if}
        {#snippet libraryContent(user:User)}
        {#if libraryFeedView&&libraryMode==='media'&&!sharedLibrary&&!librarySelection&&!libraryFilterActive&&online&&!recentlyAdded}
          {#key user.id}<HighlightStrip/>{/key}
        {/if}
        {#if view==='files'&&librarySelection}<span id="library-selection-scope" class="visually-hidden">Select files currently loaded in this view. Files on other pages are not included.</span>{/if}
        <input class="hidden-input" type="file" multiple bind:this={input} onchange={(e)=>{selectedFiles(e.currentTarget.files,uploadDestination);e.currentTarget.value='';}}/>
        {#if visibleRecoverable.length}<section class="space-banner recover-banner" aria-labelledby="recover-title"><span class="recover-icon" aria-hidden="true"><RotateCcw size={20}/></span><div class="recover-body"><p id="recover-title"><strong>{visibleRecoverable.length} unfinished upload{visibleRecoverable.length===1?'':'s'}.</strong> If a browser upload stopped, reselect its original file to resume.</p><details><summary>Review unfinished uploads</summary><ul class="recover-list">{#each visibleRecoverable as upload}<li><span class="recover-name">{upload.name}</span><span class="recover-progress">{bytes(upload.offset)} of {bytes(upload.size)}</span><span class="recover-meter" aria-hidden="true"><i style:--fill={upload.size?Math.min(1,upload.offset/upload.size):0}></i></span><button class="recover-discard" onclick={()=>discardUpload(upload.id)}>Discard upload</button></li>{/each}</ul></details></div><button class="primary recover-select" onclick={selectFiles}><Upload size={18} aria-hidden="true"/>Select files</button></section>{/if}
        {#if loadError}<div class="error" class:library-load-error={view==='files'} role="alert">{#if view==='files'}<div><strong>{loadAction==='more'?'Couldn’t load more items.':entries.length?'Couldn’t update your library.':'Couldn’t load your library.'}</strong><p>{loadError}</p>{#if entries.length}<small>Showing the last loaded items.</small>{/if}</div>{:else}{loadError}{/if}<button disabled={loading} onclick={()=>loadAction==='more'?loadMore():refresh()}>Try again</button></div>{/if}
        {#if view==='files'&&librarySelection}<SelectionActionBar count={phonePlan?selectedSlots.length:bulkItems.length} summary={phonePlan?phonePlan.summary:bulkItems.length?bytes(bulkSize):''} selectLoadedDisabled={loading||!!loadError||!canSelectLoaded} onSelectLoaded={selectLoadedFiles} onClear={()=>{clearSelection();void tick().then(()=>document.querySelector<HTMLElement>('.library-select')?.focus());}} onShare={bulkAccess.share&&bulkItems.length&&bulkItems.length<=100&&!phoneActionsBusy?openBulkShare:undefined} shareHint={bulkItems.length>100?'Share up to 100 files at a time.':phonePlan?.share.left?(bulkItems.length?`Shares the ${bulkItems.length.toLocaleString()} in openBacky. Photos only on this phone aren’t included.`:'Photos only on this phone can’t be shared from openBacky. Back them up first.'):''} shareLabel={phonePlan?.share.left&&bulkItems.length?'Share '+bulkItems.length.toLocaleString():'Share'} phone={phonePlan?{backUp:phonePlan.backUp.length,freeUp:phonePlan.freeUp.length,onBackUp:phoneActionsBusy?undefined:()=>phoneActions?.backUp(phonePlan!.backUp),onFreeUp:phoneActionsBusy?undefined:()=>void freeUpSelected(),onDelete:phoneActionsBusy?undefined:()=>phoneActions?.openDelete(selectedSlots),hint:phoneActionsBusy?'Finish the current phone action first.':phonePlan.notes[0]||''}:undefined} onAlbum={bulkAccess.album&&bulkMediaItems.length>0?()=>openBulk('bulk-album'):undefined} onMove={bulkAccess.move&&bulkItems.length?()=>openBulk('bulk-move'):undefined} onDownload={bulkAccess.download&&bulkItems.length?()=>openBulk('bulk-download'):undefined} onTrash={bulkItems.every(entry=>bulkAccess.remove(entry as SharedEntry))?()=>openBulk('bulk-delete'):undefined} trashLabel={bulkAccess.mixed?'Delete':bulkAccess.shareId?'Remove':'Trash'} onCopy={bulkAccess.copy?()=>openBulk('bulk-copy'):undefined} onSaveCopies={bulkAccess.saveCopy?()=>savingItems=bulkItems:undefined}/>
        {:else if bulkItems.length}<BulkActionBar count={bulkItems.length} label="Selected file actions" clearLabel={view==='files'?'Clear':''} onClear={view==='files'?clearSelectedFiles:clearSelection}><svelte:fragment slot="summary"><small>{bytes(bulkSize)}</small></svelte:fragment>{#if bulkAccess.move}<button class="bulk-labeled" aria-label="Move" title="Move" onclick={()=>openBulk('bulk-move')}><FolderInput size={18}/><span>Move</span></button>{/if}{#if bulkAccess.copy}<button class="bulk-labeled" aria-label="Copy" title="Copy" onclick={()=>openBulk('bulk-copy')}><Copy size={18}/><span>Copy</span></button>{/if}{#if bulkAccess.share}<button class="bulk-labeled" aria-label="Share" title="Share" disabled={bulkItems.length>100} onclick={openBulkShare}><Share2 size={18}/><span>Share</span></button>{/if}{#if bulkAccess.album&&bulkMediaItems.length>0}<button class="bulk-labeled" aria-label="Add to album" title="Add to album" onclick={()=>openBulk('bulk-album')}><ImagePlus size={18}/><span>Add to album</span></button>{/if}{#if bulkAccess.download}<button class="bulk-labeled" aria-label="Download" title="Download" onclick={()=>openBulk('bulk-download')}><Download size={18}/><span>Download</span></button>{/if}{#if bulkAccess.saveCopy}<button class="bulk-labeled" aria-label="Save copies" title="Save copies" onclick={()=>savingItems=bulkItems}><Save size={18}/><span>Save copies</span></button>{/if}{#if bulkItems.every(entry=>bulkAccess.remove(entry as SharedEntry))}<button class="bulk-danger bulk-labeled" aria-label={bulkAccess.mixed?'Delete selected files':bulkAccess.shareId?'Remove':'Move to trash'} title={bulkAccess.mixed?'Delete selected files':bulkAccess.shareId?'Remove':'Move to trash'} onclick={()=>openBulk('bulk-delete')}><Trash2 size={18}/><span>{bulkAccess.mixed?'Delete':bulkAccess.shareId?'Remove':'Trash'}</span></button>{/if}</BulkActionBar>{/if}
        {#if view==='you'}<YouPage serverVersion={release?.version??null} user={{name:user.displayName||user.email,email:user.email,image:hasAvatar(user)?'/api/avatars/'+user.id+'?v='+user.avatarVersion:undefined}} context={destinationContext} {unread} onOpen={id=>void openDestination(id)} onSignOut={logout}>{#snippet after(id:DestinationId)}{#if id==='free-up-space'&&isNativeSyncAvailable()&&cleanupReady>0}<button type="button" class="you-cleanup" aria-label={'Review '+bytes(cleanupReady)+' eligible for phone cleanup'} onclick={()=>navigate('device-cleanup')}><Recycle size={17} aria-hidden="true"/><span>Phone cleanup · <strong>{bytes(cleanupReady)}</strong> backed up and ready to review</span><ChevronRight size={16} aria-hidden="true"/></button>{/if}{/snippet}</YouPage>
        {:else if view==='inbox'}<Inbox onSummary={text=>inboxSummary=text} onUnread={count=>unread=count} onOpen={path=>{history.pushState(null,'',path);readRoute();void refresh();}}/>
        {:else if view==='free-up-space'}
          {#key user.id}<FreeUpSpace userId={user.id} {managedName} native={isNativeSyncAvailable()} onPhone={()=>navigate('device-cleanup')} onLibrary={reviewDuplicate} onTrash={()=>{spaceId='';spaceEmail='';setSpace('');navigate('trash');}}/>{/key}
        {:else if view==='device-cleanup'}
          <DeviceCleanup onBack={()=>navigate('device-backup')} onBackups={()=>{spaceId='';spaceEmail='';setSpace('');navigate('files');browseLocation('all');}}/>
        {:else if view==='device-backup'}
      {#key user.id}<DeviceBackupSettings showPageHeading={false} onCleanup={isNativeSyncAvailable()?()=>navigate('device-cleanup'):null} userId={user.id} {managedName} userName={user.displayName||user.username||''}/>{/key}
        {:else if view==='search'}<LibrarySearch state={searchState} onViewChange={state=>{searchState=state;writeRoute(true);}} onAlbum={openAlbum}/>
        {:else if view==='albums'}
          {#if seriesPage&&!albumId}
            {#key user.id+seriesPage}<AlbumSeries id={seriesPage} userId={user.id} onSeries={openSeries} onAlbum={openOuting} notify={toast}/>{/key}
          {:else if phoneAlbum&&!receivedShare&&!albumId}<PhoneAlbum folder={phoneAlbum} userId={user.id} userName={user.displayName||user.username||''} {managedName}/>{:else if receivedShare&&loading}<ContentSkeleton mode="media" label="Opening shared album…"/>{:else if !receivedShare||receivedDetail}{#key (receivedShare||'')+albumId}<Albums onSeries={()=>openSeries('all')} onReveal={revealInFiles} onPhoneAlbum={isNativeSyncAvailable()?openPhoneAlbum:null} openAccessOnLoad={!!albumId&&albumShareFor===albumId} accessWay={albumShareWay} onPicking={value=>albumPicking=value} onAccessOpened={()=>{albumShareFor='';albumShareWay='household';}} shareId={receivedShare||''} onBatch={receivedBatch} onAlbumUploadFinished={()=>void loadBatches(false)} onPhotoSaved={photoSaved} onCardToLibrary={!online||libraryNavigationOnly||!!spaceId?undefined:ownPhotosCard} {user} {albumId} bind:listState={albumListState} bind:mediaState={albumMediaState} onViewChange={()=>writeRoute(true)} onCanAdd={value=>albumCanAdd=value} showPageHeading={false} onHeading={heading=>albumHeading=heading} createRequest={albumCreateRequest} addRequest={albumAddRequest} hosted={authProvider==='magic'} onOpen={openAlbum} onOpenReceived={openReceived} notify={toast}/>{/key}{/if}
        {:else if view==='users'&&user.role==='ADMIN'}
          <Users nativeAuth={authProvider==='native'} currentUserId={user.id} onBrowse={browseSpace} onChanged={refresh}/>
        {:else if view==='config'&&user.isSuperadmin}
          <AdminPage/>
        {:else if view==='trash'||view==='activity'||view==='operations'}
          {#key view}<Recovery mode={view} admin={user.role==='ADMIN'} {transfers} onRetryTransfer={retry}/>{/key}
        {:else if view==='billing'&&authProvider==='magic'&&!Capacitor.isNativePlatform()}
          <Billing transactionId={billingTransaction}/>
        {:else if view==='account'}
          <div class="account-page you-reveal"><nav class="account-jump" aria-label="Account sections">{#each accountSections as [id,label,Icon] (id)}<button type="button" onclick={()=>document.getElementById(id)?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'})}><Icon size={18} aria-hidden="true"/>{label}</button>{/each}</nav><div class="account-sections"><AnalyticsPrivacy reminder/><div id="account-profile" class="account-card you-card"><AccountProfile {user} onChanged={profileChanged}/><div class="profile-links you-actions"><button class="secondary" onclick={()=>navigate('storage')}><HardDrive size={18}/>Storage usage</button><button class="secondary" onclick={()=>navigate('shares')}><Link2 size={18}/>Shared links</button></div></div><div class="account-card you-card"><AnalyticsPrivacy/></div><div id="account-signin" class="account-card you-card"><PasskeySettings/><AppLockSettings/>{#if authProvider==='native'}<PasswordForm onChanged={passwordChanged}/>{:else}<p class="field-help">openBacky emails you a one-use code whenever you sign in.</p>{/if}</div><div id="account-devices"><DeviceSessions/></div>
            {#if authProvider==='magic'}<section class="you-danger account-delete" aria-labelledby="account-delete-title"><h3 id="account-delete-title">Delete your account</h3><p>Deletion is by request. The privacy page explains what is removed, what must be kept and how to ask; nothing is deleted from this page.</p><a class="secondary button you-danger-action" href="https://openbacky.com/privacy/?from=app#delete-data" target="_blank" rel="noopener noreferrer">Request account deletion<ArrowUpRight size={18}/></a></section>{/if}{#if release}<p class="you-about account-about"><strong>openBacky</strong><span>{release.version}</span></p>{/if}</div></div>
        {:else if view==='storage'}
          <div class="storage-page you-reveal">
            {#if storage.recovery?.state==='recovering'||storage.recovery?.state==='hold'}<div class="notice you-note warn storage-recovery" role="status"><TriangleAlert size={20} aria-hidden="true"/><div><p><strong>Managed uploads and backups are paused.</strong> Your household is over the Free managed allowance of {allowanceLabel(storage.recovery.limitBytes)}. You can still download and permanently delete your own files. The current recovery deadline is {new Date(storage.recovery.deadline).toLocaleString(undefined,{timeZone:'UTC',timeZoneName:'short',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}, with {storage.recovery.daysRemaining} days remaining.</p><div class="you-actions"><button class="secondary" onclick={()=>navigate('files')}>Open my files</button><button class="secondary" onclick={()=>navigate('trash')}>Review my Trash</button></div></div></div>{/if}
            <section class="storage-overview you-card" aria-label="Storage usage">
            {#if storageBreakdownAvailable}<div class="storage-title you-card-head"><span class="storage-chip you-icon" aria-hidden="true"><HardDrive size={20}/></span><div><h2>{managedName}</h2>{#if authProvider==='magic'}<p class="storage-included">{#if storage.giftBytes}{allowanceLabel(storage.quota)} included with your {allowanceLabel(storage.giftBytes)} storage gift{:else}{bytes(storage.quota)} included{storage.plan==='free'?' · Free forever':''}{/if}</p>{/if}</div></div>
            <p class="storage-capacity"><strong><CountRoll value={bytes(managedUsed)}/></strong> of {bytes(storage.quota)} used in this space</p>
            <!-- One meter: your use, then the rest of your household's, against the shared allowance. -->
            <div class="meter storage-meter" role="meter" aria-label={managedName+' used in this space'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={personalPercentage} aria-valuetext={bytes(managedUsed)+' of '+bytes(storage.quota)+' used in this space'}><i style:--fill={personalPercentage/100}></i>{#if householdOthers>0}<b style:--start={personalPercentage/100} style:--fill={Math.min(1-personalPercentage/100,householdOthers/storage.quota)}></b>{/if}</div>
            {#if storage.householdManagedUsed!==undefined}<ul class="storage-legend"><li><span class="storage-key" aria-hidden="true"></span>{spaceId?spaceEmail:'You'}<strong>{bytes(managedUsed)}</strong></li><li><span class="storage-key household" aria-hidden="true"></span>{spaceId?'Rest of the household':'Rest of your household'}<strong>{bytes(householdOthers)}</strong></li></ul>{/if}
            <p class="storage-available">{#if storage.householdManagedUsed!==undefined}Your household uses {bytes(storage.householdManagedUsed)} of {bytes(storage.quota)}{:else}{personalPercentage.toFixed(1)}% used{/if} · {bytes(Math.max(0,storage.quota-(storage.householdManagedUsed??managedUsed)))} available</p>
            <div class="storage-actions you-actions"><button class="secondary" onclick={()=>navigate('files')}><FolderOpen size={18}/>Open files</button>{#if authProvider==='magic'&&!Capacitor.isNativePlatform()}<button class="secondary" onclick={()=>navigate('billing')}>Get more room</button>{/if}</div>
            {#if connections.length||connectedUsed>0}<div class="storage-connected-usage"><span class="you-icon" aria-hidden="true"><Cloud size={20}/></span><div><h3>Your storage (BYO)</h3><p><strong>{bytes(connectedUsed,'iec')}</strong> used</p></div></div>{/if}
            {:else}<div class="you-empty storage-unavailable"><span class="you-backy" aria-hidden="true"><img class="backy-mark" src="/icons/brand/whale-128.png" alt=""/></span><h2>Storage usage</h2><p>Separate usage figures are unavailable. Refresh to try again.</p></div>{/if}
            <div class="storage-facts"><div><strong><CountRoll value={bytes(storage.used)}/></strong><span>Total across all locations</span></div><div><strong><CountRoll value={storage.files.toLocaleString()}/></strong><span>Files in your space</span></div><div><strong>{bytes(storage.maxUpload)}</strong><span>Maximum file size</span></div></div>
            <p class="storage-hint">Usage includes files in Trash until permanently deleted. Only files added through openBacky are shown for your storage.</p>
          </section>

          <aside class="storage-side" aria-label="Storage details">
            {#if !loading && !loadError && online && (authProvider!=='magic' || storage.plan==='byo')}
              <B2StorageCost {connections} native={Capacitor.isNativePlatform()}/>
            {/if}
            <ul class="you-list">
              <li><button class="you-item you-press storage-row" onclick={()=>navigate('free-up-space')}><span class="storage-chip you-icon" aria-hidden="true"><Copy size={20}/></span><span class="you-item-text"><strong>Free up space</strong><small>Review exact duplicates in your library and backed-up files on your phone.</small></span><ChevronRight size={18} aria-hidden="true"/></button></li>
              <li><button class="you-item you-press storage-row" onclick={()=>navigate('trash')}><span class="storage-chip you-icon" aria-hidden="true"><Trash2 size={20}/></span><span class="you-item-text"><strong>Trash</strong><small>Deleted files still count towards your storage until they are removed for good.</small></span><ChevronRight size={18} aria-hidden="true"/></button></li>
              <li><button class="you-item you-press storage-row" onclick={()=>navigate('device-backup')}><span class="storage-chip you-icon" aria-hidden="true"><Smartphone size={20}/></span><span class="you-item-text"><strong>Device backup</strong><small>Keep this phone’s photos and videos safe in your library.</small></span><ChevronRight size={18} aria-hidden="true"/></button></li>
            </ul>
          </aside>
          {#if user.role==='ADMIN'}<Connectors {connections} hosted={authProvider==='magic'} onRefresh={refresh} onBrowse={browseLocation}/>{/if}
          </div>
        {:else if view==='received'}
          {#if receivedShare}{#if loading}<ContentSkeleton mode="rows" label="Opening shared file…"/>{:else if receivedDetail?.type==='file'}{#key receivedShare}<ReceivedFile detail={receivedDetail} onClose={closeReceived} onBatch={receivedBatch}/>{/key}{/if}{:else}<div id="shared-view-panel" role="tabpanel" aria-labelledby="shared-tab-received"><ReceivedHub onOpen={openReceived}/></div>{/if}
        {:else if view==='shares'}
          <div id="shared-view-panel" role="tabpanel" aria-labelledby="shared-tab-links">{#key user.id+':'+spaceId}<SharedLinks {user} bind:state={shareState} onViewChange={()=>writeRoute(true)} notify={toast} onBrowse={()=>navigate('files')}/>{/key}</div>
        {:else if view==='files'&&!entries.length&&(loading||loadError)}
          {#if loading}<div role="status" aria-label="Loading your library…" aria-live="polite" aria-busy="true"><LibrarySkeleton mode={q||libraryMode!=='media'?'files':'media'} {grid} grouped={libraryGrouping!=='none'} folders={libraryMode!=='documents'}/></div>{/if}
        {:else if view==='files'&&loadError&&libraryMode==='media'&&!q&&!slideshowEntries.length}
          <!-- The failure alert replaces empty-state guidance until a request succeeds. -->
        {:else if view==='files'&&libraryMode==='media'&&!q}
          <section class:plain-media={view==='files'} class="media-library" aria-label="Media library" aria-busy={loading}>
            
            {#if view==='files'&&entries.some(entry=>(entry as LibraryFolder).householdShared)}<div class="shared-folder-shortcuts" aria-label="Household folders">{#each entries.filter(entry=>(entry as LibraryFolder).householdShared) as entry}<button class="secondary" onclick={()=>openEntry(entry)} aria-label={'Open '+entry.name}><Folder size={20}/>{entry.name}<small>{detailLocation(entry)}</small><ChevronRight size={16}/></button>{/each}</div>{/if}
            {#if phoneRules.marks&&$phoneTimeline.status==='access'&&!phoneAccessDismissed}<div class="phone-card" role="region" aria-labelledby="phone-access-title"><span class="phone-card-icon" aria-hidden="true"><Smartphone size={20}/></span><div><h2 id="phone-access-title">Show photos from this phone</h2><p>See this phone's photos and videos beside your openBacky ones, with a mark for what isn't backed up yet.</p><button class="primary" onclick={()=>allowPhoneAccess()}>Allow access</button></div><button class="icon-button phone-card-close" aria-label="Dismiss" onclick={dismissPhoneAccess}><X size={18}/></button></div>{/if}
            {#if phoneReady&&$phoneTimeline.limited}<p class="phone-note" role="status">Showing only the phone photos Android lets openBacky see. <button class="text-button" onclick={()=>allowPhoneAccess(true)}>Manage access</button></p>{/if}
            {#if notBackedUp}<div class="phone-card" role="region" aria-labelledby="phone-backup-title"><span class="phone-card-icon signal" aria-hidden="true"><Smartphone size={20}/></span><div><h2 id="phone-backup-title">{notBackedUp.toLocaleString()}{phoneMore||nextCursor?'+':''} {notBackedUp===1?'photo isn’t':'photos aren’t'} backed up yet</h2><p>Back them up now, or turn on Auto Backup for this folder.</p><div class="phone-card-actions"><button class="primary" disabled={phoneActionsBusy||!notBackedUpItems.length} onclick={()=>phoneActions?.backUp(notBackedUpItems.slice(0,100))}>{notBackedUpItems.length>100?'Back up the first 100':'Back up '+notBackedUpItems.length.toLocaleString()+(phoneMore||nextCursor?' shown':'')}</button><button class="secondary" onclick={()=>navigate('device-backup')}>Auto Backup</button></div></div></div>{/if}
            {#if phoneUnavailable&&!phoneFilterUnavailable}<p class="phone-note" role="status">Showing photos saved in openBacky while phone photos are unavailable. <button type="button" class="text-button" onclick={()=>refresh()}>Refresh Photos</button></p>{/if}
            {#if (loading&&!entries.length)||($phoneTimeline.status==='starting'&&(phoneFilterUnavailable||phoneRules.phoneTiles&&!entries.length))}<ContentSkeleton mode="media" label="Loading your media…"/>
            {:else if phoneFilterUnavailable}<p class="phone-note" role="status">Photos couldn’t check which items are on this phone. <button type="button" class="text-button" onclick={()=>refresh()}>Refresh Photos</button> <button type="button" class="text-button" onclick={()=>{phoneShow='all';clearSelection();writeRoute(true);}}>Show all photos</button></p>
            {:else if !mediaGroups.some(group=>group.entries.length)&&moreMedia}<p class="phone-note" role="status">Load more media to keep looking.</p>
            {:else if !mediaGroups.some(group=>group.entries.length)}<div class="empty"><div class="empty-icon" class:empty-backy={!libraryFilterActive&&!entries.length&&!sharedLibrary}>{#if !libraryFilterActive&&!entries.length&&!sharedLibrary}<img class="backy-mark" src="/icons/brand/whale-128.png" alt="" width="56" height="56"/>{:else}<FileImage size={40}/>{/if}</div><h2>{libraryFilterActive?'No media matches these filters.':entries.length?'No media here.':sharedLibrary?'No media in this folder.':'Your media will appear here.'}</h2><p>{libraryFilterActive?'Adjust or clear the filters to see more media.':entries.length?'All items shown.':sharedLibrary?'Photos and videos in this folder appear here.':'Upload photos or videos and they\'ll be gathered here automatically.'}</p>{#if libraryFilterActive}<button class="secondary" onclick={clearLibraryFilters}>Clear filters</button>{:else if !entries.length&&!sharedLibrary}<button class="primary" disabled={uploadUnavailable} onclick={selectFiles}><Upload size={18}/>Upload media</button>{/if}</div>
            {:else}
              {#snippet photoHeading(group:DateGroup<TimelineSlot>)}<div class="media-group-heading"><h2>{group.label}</h2><span>{group.entries.length} item{group.entries.length===1?'':'s'}</span>{#if isDateSort(librarySort)}<button type="button" class="group-date-jump" aria-label={'Jump to a date from '+group.label} title="Jump to a date" aria-haspopup="dialog" onclick={event=>timeline?.openJump(event.currentTarget)}><CalendarDays size={16}/></button>{/if}<GroupSelectionCheckbox ids={groupFileIds(group.entries)} selected={bulkSelected} label={group.label} disabled={loading||!!loadError} onToggle={()=>toggleLibraryGroup(group.entries)}/></div>{/snippet}
              {#snippet photoTile(entry:TimelineSlot)}{#if entry.pendingUpload}<PendingLibraryItem name={entry.name} paused={pausedUploadIds.has(entry.id)} active={transfers.some(transfer=>transfer.id===entry.id&&transfer.status==='uploading')} progress={transfers.find(transfer=>transfer.id===entry.id&&transfer.status==='uploading')?.progress??null} mode="media"/>{:else if isPhoneSlot(entry)&&entry.phone}{@const item=entry.phone}<MediaCard {entry} thumbnailPath="" square presence={entry.presence} selected={bulkSelected.has(entry.id)} selectable selectionMode={librarySelection} onOpen={()=>openPhoneSlot(entry)} onSelect={toggleSelection} onDragSelect={dragSelect}>{#snippet thumbnail()}<DeviceMediaThumbnail {item} loadThumbnail={phoneThumbnails.load}/>{/snippet}</MediaCard>{:else}<MediaCard owner={entry.libraryShare?.person||(access.shareId?sharedOwner:null)} {entry} presence={phoneReady?entry.presence:undefined} square={view==='files'} thumbnailPath={itemPaths(entry).thumbnail} {spaceId} selected={bulkSelected.has(entry.id)} selectable selectionMode={librarySelection} onOpen={openEntry} onSelect={toggleSelection} favouritePath={itemPaths(entry).favourite} onFavourite={value=>setLibraryFavourite(entry,value)} onMore={openTileActions} onDragSelect={dragSelect}/>{/if}{/snippet}
              {#if windowPhotos}
                <VirtualPhotoGrid bind:this={photoGrid} groups={mediaGroups} heading={photoHeading} tile={photoTile}/>
              {:else}
                {#each mediaGroups as group (group.key)}
                  <section id={'library-group-'+group.key} class="media-group">
                    {#if group.key!=='all'}{@render photoHeading(group)}{/if}
                    <div class="media-grid album-style-grid">{#each group.entries as entry (entry.id)}{@render photoTile(entry)}{/each}</div>
                  </section>
                {/each}
              {/if}
            {/if}
            {#if moreMedia}<div class="panel-footer"><button class="secondary" disabled={loading||$phoneTimeline.loading} onclick={()=>loadMoreMedia()}>{loading&&loadAction==='more'||$phoneTimeline.loading?'Loading more…':'Load more media'}</button></div>{/if}
          </section>
        {:else}
          {#if shownPinned.length&&!libraryFilterActive}<PinnedFolders folders={shownPinned} fresh={pinnedFresh} storageName={folder=>allStorage?(folder.connector_id?libraryLocations.find(c=>c.id===folder.connector_id)?.name||'External storage':managedName):''} onOpen={openPinned} onMore={(folder,origin)=>openFolderSettings({id:folder.id,parent:folder.parent,name:folder.name,kind:'folder',size:0,mime:null,created:0,modified:0,connector_id:folder.connector_id,owner:folder.owner.id,...(folder.shared?{householdShared:true,sharedBy:folder.owner,sharedPermission:folder.libraryShare?.permission}:{})} as Entry,origin)}/>{/if}
          <section class:folder-view={!!parent} class:files-view={libraryMode==='files'||libraryMode==='documents'} class="file-panel" aria-busy={loading} aria-label={access.shareId?'Shared folder contents':undefined}><div class="panel-toolbar"><h2>{q?'Results':libraryMode==='documents'?'Documents':'Files & folders'}</h2><div class="folder-toolbar-actions"></div></div>
          {#if loading&&!entries.length}<ContentSkeleton mode={grid?'cards':'rows'} label="Loading your files…"/>
          {:else if !displayedEntries.length}{@const firstRun=!libraryFilterActive&&!q&&!sharedLibrary&&libraryMode!=='documents'}<div class="empty"><div class="empty-icon" class:empty-backy={firstRun}>{#if firstRun}<img class="backy-mark" src="/icons/brand/whale-128.png" alt="" width="56" height="56"/>{:else if libraryMode==='documents'}<FileText size={40}/>{:else}<FolderOpen size={40}/>{/if}</div><h2>{libraryFilterActive?(libraryMode==='documents'?'No documents match these filters.':'No files match these filters.'):q?'No matching files.':sharedLibrary?'This folder is empty.':libraryMode==='documents'?'No documents here yet.':'A fresh space for your files.'}</h2><p>{libraryFilterActive?'Adjust or clear the filters to see more files.':q?'Try a different name or a shorter search.':sharedLibrary?(access.upload?'Add files to this shared folder.':'Files added by the owner will appear here.'):libraryMode==='documents'?'PDFs, text, spreadsheets and presentations appear here.':'Upload files or create a folder to get started.'}</p>{#if libraryFilterActive}<button class="secondary" onclick={clearLibraryFilters}>Clear filters</button>{:else if sharedLibrary&&access.upload&&access.shareId&&parent}<CollectionUpload destination={{folderShareId:access.shareId,parent}} label="Add files to folder" onComplete={()=>refresh()}/>{:else if !q&&!sharedLibrary}<button class="primary" disabled={uploadUnavailable} onclick={selectFiles}><Upload size={18}/>{libraryMode==='documents'?'Upload documents':'Upload files'}</button><small>Up to {bytes(storage.maxUpload)} per file</small>{/if}</div>
          {:else}<div class:grid class="file-list" role="list" aria-label={libraryMode==='documents'?'Documents':'Files and folders'}>
            {#if !grid}<div class="table-head" aria-hidden="true"><span></span><span>Name</span><span>Last modified</span><span>File size</span><span></span></div>{/if}
             {#each fileGroups as group (group.key)}<div class="file-section" role={group.key==='all'?'presentation':'listitem'} aria-labelledby={group.key==='all'?undefined:'file-group-'+group.key}>{#if group.key!=='all'}<div class="file-group-heading"><strong id={'file-group-'+group.key}>{group.label}</strong><span>{group.entries.length.toLocaleString()+(group.key!=='folders'?(group.entries.length===1?' item':' items'):'')}</span><GroupSelectionCheckbox ids={groupFileIds(group.entries)} selected={bulkSelected} label={group.label} disabled={loading||!!loadError} onToggle={()=>toggleLibraryGroup(group.entries)}/></div>{/if}<div class="file-section-items" role={group.key==='all'?'presentation':'list'} aria-labelledby={group.key==='all'?undefined:'file-group-'+group.key}>{#each group.entries as entry (entry.id)}{#if entry.pendingUpload}<PendingLibraryItem name={entry.name} paused={pausedUploadIds.has(entry.id)} active={transfers.some(transfer=>transfer.id===entry.id&&transfer.status==='uploading')} mode={grid?'grid':'row'}/>{:else}{@const EntryIcon=icon(entry)}{@const rowAccess=itemAccess(entry)}<div class:selected-row={bulkSelected.has(entry.id)} class:selection-mode={librarySelection&&entry.kind==='file'} class:folder-row={entry.kind==='folder'} class:media-thumbnail={grid&&!!entry.preview_kind} class:menu-open={menu===entry.id} class:shared-folder={!!(entry as LibraryFolder).householdShared} class="file-row" class:revealed={revealed.id===entry.id&&revealed.parent===parent} data-entry-id={entry.id} role="listitem" aria-labelledby={'file-label-'+entry.id} oncontextmenu={event=>{if(librarySelection||!(entry.kind==='folder'||entryHasMenu(entry)))return;event.preventDefault();const row=event.currentTarget as HTMLElement;if(entry.kind==='folder')openFolderSettings(entry,row.querySelector('.file-icon'));else menu=entry.id;}}>
              {#if librarySelection&&entry.kind==='file'}<button class="row-selection-target" tabindex="-1" aria-hidden="true" aria-label={(bulkSelected.has(entry.id)?'Deselect ':'Select ')+entry.name} aria-pressed={bulkSelected.has(entry.id)} onclick={()=>toggleSelection(entry)}></button>{/if}
              {#if entry.kind==='file'}<button class="item-selector" aria-label={(bulkSelected.has(entry.id)?'Deselect ':'Select ')+entry.name} aria-pressed={bulkSelected.has(entry.id)} onclick={()=>toggleSelection(entry)}>{#if bulkSelected.has(entry.id)}<Check size={16}/>{/if}</button>{:else}<span class="selector-spacer"></span>{/if}
              <button class="file-name" aria-pressed={librarySelection&&entry.kind==='file'?bulkSelected.has(entry.id):undefined} onclick={event=>openOrToggleSelection(entry,event.currentTarget)} title={(librarySelection&&entry.kind==='file'?(bulkSelected.has(entry.id)?'Deselect ':'Select '):entry.kind==='folder'?'Open ':entry.preview_kind?'Preview ':'Download ')+entry.name}>
                <span class:folder={entry.kind==='folder'} class:media-folder={grid&&entry.kind==='folder'&&!!entry.folder_stats?.cover_id} class:has-preview={!!entry.preview_kind} class="file-icon">
                  {#if entry.kind==='folder'}
                    {#if entry.folder_stats?.cover_id}<Thumbnail path={itemPaths({id:entry.folder_stats.cover_id}).thumbnail} {spaceId} kind="folder"/><span class="folder-cover-icon"><Folder size={19}/></span>{:else}<EntryIcon size={34}/>{/if}
                  {:else if entry.preview_kind}{#key `${entry.focal_x}-${entry.focal_y}-${entry.focal_manual}-${entry.edited??''}-${grid}`}<Thumbnail path={itemPaths(entry).thumbnail} {spaceId} kind={entry.preview_kind} focalX={entry.focal_x} focalY={entry.focal_y} highQuality={grid&&!!entry.focal_manual&&entry.preview_kind==='image'}/>{/key}{:else}<EntryIcon size={grid?34:24}/>{/if}
                  {#if entry.libraryShare}<span class="file-owner"><OwnerAvatar person={entry.libraryShare.person}/></span>{:else if (entry as LibraryFolder).sharedBy}<span class="file-owner"><OwnerAvatar person={(entry as LibraryFolder).sharedBy!}/></span>{/if}
                  {#if grid&&entry.kind==='file'&&entry.favourite}<span class="file-star" aria-hidden="true"><Star size={13} fill="currentColor"/></span>{/if}
                  {#if grid&&entry.preview_kind==='video'}<span class="file-kind" class:timed={!!clipLength(entry.duration_ms)} aria-hidden="true"><Play size={12} fill="currentColor"/>{clipLength(entry.duration_ms)}</span>{/if}
                </span>
                <span class:folder-caption={entry.kind==='folder'}><strong id={'file-label-'+entry.id}>{#if entry.kind==='file'}<FileName name={entry.name}/>{:else}{entry.name}{/if}</strong>{#if entry.kind==='folder'}<span class="folder-summary">{#if (entry as LibraryFolder).householdShared}<span>{(entry as LibraryFolder).sharedBy?'Shared by '+sharePerson((entry as LibraryFolder).sharedBy!):'Shared folder'}</span>{#if allStorage}<span class="storage-hint storage-tag">{detailLocation(entry)}</span>{/if}{:else if entry.folder_stats?.total!==undefined}<span>{entry.folder_stats.total===0?'Empty folder':entry.folder_stats.total.toLocaleString()+' item'+(entry.folder_stats.total===1?'':'s')}</span>{:else}<span>{loading?'Counting…':'Count unavailable'}</span>{/if}{#if allStorage&&!(entry as LibraryFolder).householdShared}<span class="storage-hint storage-tag">{detailLocation(entry)}</span>{/if}</span>{:else if grid}<small><span class="visually-hidden">File size: </span>{bytes(entry.size)} · <span class="visually-hidden">Added </span>{relativeTime(entry.created)}{#if locationId==='all'}<span class="storage-hint"> · {detailLocation(entry)}</span>{/if}</small>{:else}<small class="file-compact-meta"><span class="visually-hidden">File size: </span>{bytes(entry.size)}<span class="compact-modified"> · <span class="visually-hidden">Last modified: </span>{date(entry.modified)}</span>{#if locationId==='all'} · {detailLocation(entry)}{/if}</small>{/if}</span>
              </button>
              <span class="file-date"><span class="visually-hidden">Last modified: </span>{(entry as LibraryFolder).householdShared?'Shared':date(entry.modified)}</span><span class="file-size"><span class="visually-hidden">File size: </span>{entry.kind==='folder'?'—':bytes(entry.size)}{#if locationId==='all'}<span class="storage-hint"> · {detailLocation(entry)}</span>{/if}</span>
              <!-- Focus after activation so deferred row layout cannot cancel a WebKit mouse click. -->
              {#if entry.kind==='folder'}<div class="row-menu"><button class="icon-button" aria-label={'Folder settings for '+entry.name} aria-haspopup="dialog" onclick={event=>openFolderSettings(entry,(event.currentTarget.closest('.file-row') as HTMLElement|null)?.querySelector<HTMLElement>('.file-icon')||event.currentTarget)}><MoreHorizontal size={20}/></button></div>
              {:else if entryHasMenu(entry)}<div class="row-menu"><Dropdown open={menu===entry.id} label={'Actions for '+entry.name} mobileSheet sheetTitle={entry.name} sheetThumbnail={entry.kind==='file'&&['image','video'].includes(entry.preview_kind||'')?{path:itemPaths(entry).thumbnail,spaceId,kind:entry.preview_kind!,focalX:entry.focal_x,focalY:entry.focal_y}:undefined} fitViewport onClose={()=>menu=null}><svelte:fragment slot="trigger"><button class="icon-button" aria-label={'Actions for '+entry.name} aria-expanded={menu===entry.id} onmousedown={event=>{if(event.button===0)event.preventDefault();}} onclick={event=>{menu=menu===entry.id?null:entry.id;event.currentTarget.focus({preventScroll:true});}}><MoreHorizontal size={20}/></button></svelte:fragment>{#if rowAccess.rename(entry as SharedEntry)}<button onclick={()=>openModal('rename',entry)}><Pencil size={16}/>Rename</button>{/if}{#if rowAccess.move}<button onclick={()=>openModal('move',entry)}><FolderInput size={16}/>Move</button>{/if}{#if rowAccess.copy}<button onclick={()=>openModal('copy',entry)}><Copy size={16}/>Copy</button>{/if}{#if rowAccess.album&&entry.kind==='file'&&['image','video'].includes(entry.preview_kind||'')}<button onclick={()=>openAlbumPicker(entry)}><ImagePlus size={16}/>Add to albums</button>{/if}{#if entry.kind==='file'&&entry.preview_kind}<button onclick={()=>{menu=null;preview=entry;}}><Eye size={16}/>Preview</button>{/if}{#if rowAccess.download&&entry.kind==='file'}<a href={resource(itemPaths(entry).download)} data-sveltekit-reload onclick={()=>menu=null}><Download size={16}/>Download</a>{/if}{#if rowAccess.details}<button onclick={()=>openModal('details',entry)}><Info size={16}/>Details</button>{/if}{#if rowAccess.share}<button onclick={()=>openModal('share',entry)}><Share2 size={16}/>Share</button>{/if}{#if rowAccess.remove(entry as SharedEntry)}<button class="destructive" onclick={()=>openModal('delete',entry)}><Trash2 size={16}/>{rowAccess.shareId?'Remove':'Delete'}</button>{/if}</Dropdown></div>{/if}
            </div>{/if}{/each}</div></div>{/each}</div>{/if}
            {#if nextCursor}<div class="panel-footer"><button class="secondary small" disabled={loading} onclick={()=>loadMore()}>{loading&&loadAction==='more'?'Loading more…':'Load more'}</button></div>{/if}
          </section>
          {#if entries.length&&!q&&!libraryFilterActive&&online&&!sharedLibrary}<p class="library-drop-hint">You can also drag files into this page to upload.</p>{/if}
        {/if}
        {/snippet}
        {#if view==='files'&&!q&&libraryMode==='media'}<div class="library-view-panel" id="library-view-panel">{@render libraryContent(user)}</div>{:else if view==='files'&&!q}<div class="library-view-panel" id="library-view-panel" role="tabpanel" aria-labelledby={'library-tab-'+libraryMode} tabindex="0">{@render libraryContent(user)}</div>{:else}{@render libraryContent(user)}{/if}
        {#if view==='files'&&!q}<MobileTimeline bind:this={timeline} stampForOffset={photoGrid?(y)=>{const entry=photoGrid?.entryAt(y);return entry?timelineDate(entry):undefined;}:undefined} direction={libraryDirection} months={online&&libraryFeedView&&(!phoneReady||phoneShow==='all')?libraryMonths:null} unindexed={phoneMore} dateBasis={photosView?(librarySort==='created'?'taken':'added'):undefined} target="#library-view-panel" items={timelineFiles.map(entry=>({id:entry.id,stamp:timelineDate(entry)}))} context={String(listRequest)} hasMore={moreMedia} busy={loading||$phoneTimeline.loading} suspended={!!modal||!!preview||sidebar||!!menu||libraryControlsOpen||actionSheet} chronological={librarySort==='created'||librarySort==='uploaded'} onJump={jumpToLibraryDate}/>{/if}
      </main>
    </div>
    {#if view==='files'&&!sharedLibrary&&!librarySelection}<div class="shell-blob"><BlobButton bind:element={blobButton} label="Add" expanded={addSheet||photosAdd} controls={addSheet||photosAdd?'shell-add-sheet':undefined} disabled={libraryNavigationOnly} onclick={()=>photosView?openPhotosAdd():openFilesAdd()}/></div>{/if}
    <BottomBar hidden={(view==='files'&&librarySelection)||albumPicking} tabs={shellTabs} active={tab} onSelect={openTab} bind:searchButton onSearch={()=>archiveSearch?.show()}/>
    <ShortcutsSheet bind:open={shortcutsOpen}/>
    <PhotosAddSheet bind:open={addSheet} bind:value={filesDestination} origin={blobButton} files title={parent?'Add to '+(breadcrumbs.at(-1)?.name||'this folder'):'Add to Files'} closeLabel="Close add to Files" chooseLabel="Choose files" path={filesAddPath} keptOut={filesAddKeptOut} note="Photos and videos you add here also appear in Photos." keptOutNote="This folder is kept out of Photos. Photos and videos you add here stay in Files, not in Photos." locations={photosLocations} folders={knownFolders} foldersReady={foldersLoaded} loadError={photosFoldersError} unavailable={!online?'Reconnect to upload files.':storage.maxUpload<=0?(loading?'Loading storage details…':'Load your library before uploading.'):libraryNavigationOnly||receivedShare?'Choose one of your own storage locations to upload.':''} onRetry={openFilesAdd} onCreated={createdDestinationFolder} onChoose={()=>void choosePhotos(filesDestination,'files')} onNewFolder={()=>{addSheet=false;void openModal('folder');}} newFolderDetail={createFolderDetail} newFolderDisabled={createFolderDisabled}/>
    <PhotosAddSheet bind:open={photosAdd} bind:value={photosDestination} origin={blobButton} path={photosAddPath} keptOut={photosAddKeptOut} locations={photosLocations} folders={knownFolders} foldersReady={foldersLoaded} loadError={photosFoldersError} unavailable={!online?'Reconnect to add photos.':storage.maxUpload<=0?(loading?'Loading storage details…':'Load your library before adding photos.'):''} onRetry={openPhotosAdd} onCreated={createdDestinationFolder} onChoose={()=>void choosePhotos(photosDestination,'photos')}/>
    {#if folderSheetFolder}{@const folderEntry=folderSheetEntry||currentFolderEntry()}{@const rights=folderSheetEntry?itemAccess(folderSheetEntry):folderAccess}{@const own=folderSheetEntry?!(folderSheetEntry as LibraryFolder).householdShared:!folderSheetFolder.shared}
      <FolderSettingsSheet bind:open={folderSheet} folder={folderSheetFolder} origin={folderSheetOrigin} userId={user.id} {spaceId} description={folderDescription(folderSheetEntry)} pinned={pinnedFolders.some(folder=>folder.id===folderSheetFolder.id)} onPin={pinsAllowed&&online?on=>setPinned({...folderSheetFolder,parent:folderEntry.parent},on):undefined}
        onShare={own&&rights.share&&(folderSheetEntry||!folderAccess.shareId)?()=>void openModal('share',folderEntry):undefined} onRename={own&&rights.rename(folderEntry as SharedEntry)?()=>void openModal('rename',folderEntry):undefined} onMove={own&&rights.move?()=>void openModal('move',folderEntry):undefined} onCopy={own&&rights.copy?()=>void openModal('copy',folderEntry):undefined}
        onDetails={own&&folderSheetEntry?.folder_stats&&rights.details?()=>void openModal('details',folderEntry):undefined} onRemove={own&&rights.remove(folderEntry as SharedEntry)?()=>void openModal('delete',folderEntry):undefined} removeLabel={rights.shareId?'Remove':'Delete'}
        peopleShareId={!folderSheetEntry&&folderAccess.managePeople?folderAccess.shareId:''} onKeepOut={keptOut} onError={toast}/>
    {/if}
    {#if moveKind}<MoveSheet open kind={moveKind} bind:value={destination} subject={selected?`“${selected.name}”`:`${bulkItems.length} selected ${bulkItems.length===1?'file':'files'}`} help={modal==='move'&&selected?.kind==='folder'?'Folders stay in their storage location.':modal==='bulk-move'||modal==='bulk-copy'?'Files are transferred by the server. Successful files stay changed if another file has a name conflict.':'The server transfers originals between storage locations; your browser does not download and upload them.'} pinned={movePinned} locations={destinationLocationChoices} folders={destinationFolders} {busy} error={modalError} onCreated={createdDestinationFolder} onSubmit={()=>void submitModal()} onClose={()=>{if(!busy)modal='';}}/>{/if}
    {#if actionEntry}{@const tile=actionEntry}{@const tileAccess=itemAccess(tile)}
      <TileActionSheet bind:open={actionSheet} entry={tile} origin={actionOrigin} thumbnailPath={itemPaths(tile).thumbnail} {spaceId} favouritePath={itemPaths(tile).favourite} downloadHref={tileAccess.download?resource(itemPaths(tile).download):''} removeLabel={tileAccess.shareId?'Remove':'Move to Trash'} onFavourite={setLibraryFavourite} onShare={tileAccess.share?()=>void openModal('share',tile):undefined} onAlbum={tileAccess.album&&['image','video'].includes(tile.preview_kind||'')?()=>void openAlbumPicker(tile):undefined} onMove={tileAccess.move?()=>void openModal('move',tile):undefined} onCopy={tileAccess.copy?()=>void openModal('copy',tile):undefined} onRename={tileAccess.rename(tile as SharedEntry)?()=>void openModal('rename',tile):undefined} onDetails={tileAccess.details?()=>void openModal('details',tile):undefined} onRemove={tileAccess.remove(tile as SharedEntry)?()=>void openModal('delete',tile):undefined} onError={toast}/>
    {/if}
  </div>
{/if}

{#if user&&isNativeSyncAvailable()}<PhoneActions bind:this={phoneActions} bind:busy={phoneActionsBusy} userId={user.id} deviceTrash={$phoneTimeline.deviceTrash} retentionDays={trashRetentionDays} {toast} onChanged={phoneChanged} onOpenBackyDelete={openPhoneDelete}/>{/if}
{#if preview&&viewerEntry}<MediaViewer entry={viewerEntry} basePath={viewerBase} query={storedPreview?itemPaths(preview).query:''} context={phoneContext}
  deviceItem={preview.phone||(preview.edited?undefined:previewPhoneCopy)} phoneNavigation={phoneReady} loadPhonePreview={phoneThumbnails.load}
  allowDownload={preview.phone?!!preview.copyId:previewAccess.download}
  renamePath={storedPreview&&previewAccess.rename(preview as SharedEntry)&&(previewAccess.shareId||!spaceId||spaceId===user?.id)?(previewAccess.shareId?'/received/'+previewAccess.shareId+'/items/':'/entries/')+preview.id:''} onRenamed={renamedPreview}
  tagEntryId={storedPreview&&!previewAccess.shareId&&(!spaceId||spaceId===user?.id)?preview.id:''} canTag={storedPreview&&!previewAccess.shareId}
  favouritePath={storedPreview&&(previewAccess.shareId||!spaceId||spaceId===user?.id)?itemPaths(preview).favourite:''}
  editOwner={storedPreview&&!previewAccess.shareId&&(!spaceId||spaceId===user?.id)?user?.id||'':''}
  onPhotoSaved={photoSaved}
  onCardMade={storedPreview&&(!spaceId||spaceId===user?.id)&&!uploadUnavailable?libraryCard:undefined}
  cardDestination={destinationPath(defaultUploadDestination(),{managedName,locations:photosLocations,folders:knownFolders})}
  onSaveCopy={storedPreview&&previewAccess.saveCopy?()=>{if(preview)savingItems=[preview];}:undefined}
  onShare={storedPreview&&previewAccess.share?()=>{if(preview)void openModal('share',preview);}:undefined}
  onAddToAlbum={storedPreview&&previewAccess.album&&['image','video'].includes(preview.preview_kind||'')?()=>{if(preview)void openAlbumPicker(preview);}:undefined}
  onMove={storedPreview&&previewAccess.move?()=>{if(preview)void openModal('move',preview);}:undefined}
  onCopy={storedPreview&&previewAccess.copy?()=>{if(preview)void openModal('copy',preview);}:undefined} {spaceId}
  onBackUpPhone={preview.phone&&!preview.copyId&&!phoneActionsBusy?backUpViewerPhoto:undefined}
  onDeletePhone={preview.phone&&!preview.copyId&&$phoneTimeline.deviceTrash&&!phoneActionsBusy?deleteViewerPhonePhoto:undefined}
  onRemoveFromPhone={previewPhoneCopy&&$phoneTimeline.deviceTrash&&!phoneActionsBusy?()=>{if(previewPhoneCopy)void phoneActions?.freeUp([previewPhoneCopy]);}:undefined}
  onDelete={storedPreview&&(previewAccess.shareId?previewAccess.remove(preview as SharedEntry):!spaceId||spaceId===user?.id)?deletePreview:undefined}
  onFocalChanged={storedPreview&&!previewAccess.shareId&&(!spaceId||spaceId===user?.id)?updated=>{entries=entries.map(item=>item.id===updated.id?{...item,...updated}:item);preview=entries.find(item=>item.id===updated.id)||preview;}:undefined}
  onPrevious={viewerIndex>0?()=>adjacentPreview(-1):undefined} onNext={viewerIndex>=0&&(viewerIndex<viewerEntries.length-1||moreMedia)?()=>adjacentPreview(1):undefined}
  onSlideshowPrevious={slideIndex>0?()=>adjacentPreview(-1,true):null} onSlideshowNext={slideIndex>=0&&(slideIndex<slideshowEntries.length-1||moreMedia)?()=>adjacentPreview(1,true):null}
  onClose={()=>preview=null}/>{/if}
{#if savingItems}<ShareSaveCopy shareId={savingItems[0]?.libraryShare?.downloadId||(receivedShare?'':libraryDownloadShare)||access.shareId} items={savingItems} onClose={()=>savingItems=null} onBatch={batch=>{savingItems=null;bulkSelected=new Set();receivedBatch(batch);}}/>{/if}

{#if publicPreview&&sharedFile}{#key publicToken}<MediaViewer entry={sharedFile} basePath={'/public/'+publicToken} onClose={()=>publicPreview=false}/>{/key}{/if}
<ToastStack {message} serial={toastSerial} warning={!!message&&message===selectionToast} onDismiss={()=>{message='';clearTimeout(toastTimer);}}/>
{#if user&&visibleBatches.length}<section class="batch-panel" aria-label="File operations"><div class="batch-heading"><button class="batch-heading-toggle" aria-expanded={batchesOpen} onclick={()=>batchesOpen=!batchesOpen}><span class="batch-heading-icon" aria-hidden="true"><FolderInput size={18}/></span><span class="batch-heading-text">{visibleActiveBatches?`${visibleActiveBatches} file operation${visibleActiveBatches===1?'':'s'} in progress`:'Recent file operations'}</span><ChevronRight size={18} class={batchesOpen?'rotate':''}/></button><button class="icon-button batch-dismiss" aria-label="Dismiss file operations" title="Dismiss file operations" onclick={dismissBatches}><X size={18}/></button></div>{#if batchesOpen}<div class="batch-list">{#each visibleBatches as batch}{@const running=batch.status==='pending'||batch.status==='running'}<article class="batch-operation" class:running class:failed={batch.status==='completed_with_errors'}><div class="batch-summary"><strong>{#if batch.albumUploadName}Personal copy · {batch.albumUploadName}{:else}{batch.kind==='copy'?'Copying':'Moving'} {batch.total} {batch.total===1?'file':'files'}{/if}</strong><small class="you-chip" class:danger={batch.status==='completed_with_errors'} class:quiet={batch.status==='cancelled'}>{#if batch.status==='completed_with_errors'}{batch.failed} failed{:else if batch.status==='cancelled'}Stopped{:else}<CountRoll value={batch.completed+batch.failed}/> of {batch.total}{/if}</small></div><div class="meter batch-meter" aria-label={`${batch.completed+batch.failed} of ${batch.total} processed`}><i style:--fill={batch.total?(batch.completed+batch.failed)/batch.total:0}></i></div>{#if batch.items?.length}<small class="batch-error">{batch.items[0].error}{batch.items.length>1?` · ${batch.items.length-1} more`:''}</small>{/if}<div class="batch-actions">{#if running}<button onclick={()=>batchAction(batch,'cancel')}>Cancel</button>{:else if batch.failed}<button onclick={()=>batchAction(batch,'retry')}><RefreshCw size={14}/>Retry failed</button>{/if}</div></article>{/each}</div>{/if}</section>{/if}


<ShareSheet bind:open={()=>modal==='share',open=>{if(!open&&modal==='share')modal='';}} target={selected&&modal==='share'?{kind:selected.kind==='folder'?'folder':'file',id:selected.id,name:selected.name}:null} hosted={authProvider==='magic'} notify={toast}/>
<AddToAlbumSheet bind:open={()=>modal==='album'||modal==='bulk-album',open=>{if(!open&&(modal==='album'||modal==='bulk-album'))modal='';}} items={modal==='album'&&selected?[selected]:bulkItems} userId={user?.id||''} onDone={failed=>{if(modal==='bulk-album'||!selected){bulkSelected=new Set(failed);void refresh();}}} onOpenAlbum={album=>{if(album.received_share_id)openReceived(album.received_share_id);else openAlbum(album.id);}} onShareAlbum={album=>shareAlbumNext(album.id)} onShareJustThese={bulkItems.length>1?()=>{modal='bulk-share';}:undefined}/>
<SelectionShareSheet bind:open={()=>modal==='bulk-share',open=>{if(!open&&modal==='bulk-share')modal='';}} items={bulkItems} canAlbum={bulkAccess.album} onCreated={(id,way)=>{clearSelection();shareAlbumNext(id,way);}} onAddToAlbum={()=>{modal='bulk-album';}}/>
{#if modal&&!moveKind&&!sheetModals.includes(modal)}
  <!-- Share the mobile action sheet's scroll-lock lifecycle when opening a dialog. -->
  <Dialog.Root open onOpenChange={open=>{if(!open&&!busy)modal='';}}>
  <Dialog.Portal>
  <div class="modal-backdrop" role="presentation"><Dialog.Content class={'modal'+(modal==='share'?' share-modal':'')+(modal==='delete'?' delete-modal':'')+(modal==='folder'&&!parent?' destination-modal':'')} aria-labelledby="modal-title" onEscapeKeydown={event=>{if(busy)event.preventDefault();}} onInteractOutside={event=>event.preventDefault()}>
    {#if modal==='delete'}<div class="delete-emblem" aria-hidden="true"><Trash2 size={25}/></div>{/if}
    <div class="modal-title"><h2 id="modal-title">{modal==='folder'?'New folder':modal==='rename'?'Rename':modal==='move'||modal==='bulk-move'?'Move to folder':modal==='copy'||modal==='bulk-copy'?'Copy to folder':modal==='bulk-download'?'Download selected files?':modal==='delete'?(phoneDelete?.scope==='everywhere'?'Delete everywhere?':deleteMixed?'Delete selected files?':deleteOnlyShared?'Remove from shared folder?':permanentDelete?'Permanently delete?':'Move to trash?'):modal==='details'?'Details':'People with access'}</h2><button class="icon-button" disabled={busy} aria-label="Close dialog" onclick={()=>modal=''}><X size={21}/></button></div>
    <form onsubmit={submitModal}>
      {#if modal==='folder'}{#if parent}<div class="add-destination compact"><span class="add-destination-icon"><FolderOpen size={18}/></span><span><small>Create inside</small><strong>{addDestinationPath}</strong></span></div>{/if}<label>Name<input bind:value={inputName} required maxlength={240} placeholder="Folder name"/></label>{#if !parent}<div class="destination-modal-body folder-destination"><p>Create this folder in: <strong>{folderModalPath||'choose a storage or folder'}</strong></p><DestinationTree bind:value={destination} bind:path={folderModalPath} locations={[{id:'managed',name:managedName},...connections.map(connection=>({id:connection.id,name:connection.name}))]} folders={knownFolders}/><p class="field-help">The new folder will use the selected destination. B2 stores objects by key, so no empty folder object is created in the bucket.</p></div>{/if}
      {:else if modal==='rename'}<label>Name<input bind:value={inputName} required maxlength={240}/></label>
      {:else if modal==='delete'}
        {#if phoneDelete?.scope==='everywhere'}<p class="field-help">First, Android asks to move {phoneDelete.phone.length.toLocaleString()} from this phone to its trash. If you cancel there, nothing is deleted in openBacky.</p>{/if}
        {#if deleteOnlyShared}<p><strong class="filename">{selected?.name||`${deleteItems.length} selected ${deleteItems.length===1?'file':'files'}`}</strong> will be removed from {selected?'its shared folder':'their shared folders'}.</p><p class="field-help">The owner can still find a removed file in Trash.</p>
        {:else}
          {#if deleteMixed}<p>{deleteOwnedItems.length} owned {deleteOwnedItems.length===1?'file will':'files will'} move to Trash. Shared access to {deleteOwnedItems.length===1?'this file':'these files'} stops immediately.</p><p>{deleteSharedItems.length} shared {deleteSharedItems.length===1?'file will be removed from its shared folder':'files will be removed from their shared folders'}. The owners can still find removed files in Trash.</p>
          {:else if selected}<p><strong class="filename">{selected.name}</strong> {selected.kind==='folder'?'and its contents ':''}{permanentDelete?'will be permanently deleted. This cannot be undone.':'will move to Trash.'} Shared access stops immediately.</p>
          {:else}<p><strong>{deleteItems.length} selected {deleteItems.length===1?'file':'files'}</strong> {permanentDelete?'will be permanently deleted. This cannot be undone.':'will move to Trash.'} Shared access stops immediately.</p>{/if}
          <DeleteImpact ids={deleteOwnedItems.map(entry=>entry.id)} folderIds={deleteOwnedItems.filter(entry=>entry.kind==='folder').map(entry=>entry.id)} bind:ready={deleteImpactReady}/>
          {#if !deleteMixed&&!phoneDelete}<label class="permanent-delete-option"><input type="checkbox" bind:checked={permanentDelete}/><span><strong>Permanently delete</strong><small>Skip Trash. This cannot be undone.</small></span></label>{/if}
          <p class="field-help">{permanentDelete&&!deleteMixed?`Permanent deletion removes ${selected?'this item':'the files'} from your library and cannot be reversed.`:`You can restore ${deleteMixed?'your files':selected?'this item':'the files'} before the retention period ends.`}{!selected?' A file that cannot be changed will remain selected.':''}</p>
        {/if}
      {:else if modal==='bulk-download'}<p>Your browser will start {bulkItems.length} separate {bulkItems.length===1?'download':'downloads'} totalling {bytes(bulkSize)}. It may ask you to allow multiple downloads.</p><p class="field-help">Each file keeps its original name. No archive is created.</p>
      {:else if modal==='details'&&selected}<div class="details-summary"><span class:folder={selected.kind==='folder'} class="details-icon">{#if selected.kind==='folder'}<Folder size={27}/>{:else}<FileIcon size={27}/>{/if}</span><div><strong class="filename">{selected.name}</strong><small>{detailType(selected)}</small></div></div>{#if selected.kind==='file'}<MediaMetadata entry={selected} path={'/entries/'+selected.id+'/media'}/><div class="details-list"><div><dt>Storage</dt><dd>{detailLocation(selected)}</dd></div></div>{:else}<dl class="details-list"><div><dt>Size</dt><dd>{bytes(selected.folder_stats?.total_size||0)}</dd></div><div><dt>Contents</dt><dd>{selected.folder_stats?.total||0} items</dd></div><div><dt>Storage</dt><dd>{detailLocation(selected)}</dd></div><div><dt>Modified</dt><dd>{detailDate(selected.modified)}</dd></div><div><dt>Uploaded at</dt><dd>{detailDate(selected.created)} · {relativeTime(selected.created)}</dd></div></dl>{/if}{#if selected.kind==='file'&&(!spaceId||spaceId===user?.id)}<div class="details-tags"><Tags entryId={selected.id}/></div>{/if}
      {/if}
      {#if modalError}<div class="error" role="alert">{modalError}</div>{/if}
      <div class="modal-actions"><button type="button" class="secondary" disabled={busy} onclick={()=>modal=''}>{modal==='details'||modal==='share'?'Done':'Cancel'}</button>{#if modal!=='details'&&modal!=='share'}<button class:danger={modal==='delete'} class="primary" disabled={busy||(modal==='delete'&&!deleteImpactReady)||(modal==='folder'&&!parent&&!destination)} aria-busy={busy||undefined}>{#if busy}<BusyRing/>{/if}{modal==='delete'?(phoneDelete?.scope==='everywhere'?'Delete everywhere':deleteMixed?'Delete selected files':deleteOnlyShared?'Remove':permanentDelete?'Permanently delete':'Move to trash'):modal==='bulk-download'?'Download files':modal==='folder'?'Create folder':modal==='copy'||modal==='bulk-copy'?'Copy here':modal==='bulk-move'?'Move here':'Save changes'}</button>{/if}</div>
    </form>
  </Dialog.Content></div>
  </Dialog.Portal>
  </Dialog.Root>
{/if}

<style>
  /* Sign out covers the app so nothing else is tapped mid-teardown; it fades in after a beat so a quick sign out doesn't flash. */
  .signing-out{position:fixed;inset:0;z-index:calc(var(--layer-select,320) + 10);animation:signing-out-in .2s ease-out .2s both}
  @keyframes signing-out-in{from{opacity:0}to{opacity:1}}
  .hero-film-link{position:absolute;inset:calc(var(--safe-top,0px) + 56px) 0 var(--hero-title-cover,48px);pointer-events:auto}
  .hero-film-play{display:inline-flex;align-items:center;gap:8px;min-height:var(--hit,44px);padding:0 18px 0 14px;border-radius:var(--radius-pill);background:var(--on-shell);color:var(--shell);font-size:.9375rem;font-weight:700;text-decoration:none;transition:background-color .16s ease-out}
  .hero-film-play:hover{background:color-mix(in srgb,var(--on-shell) 86%,var(--shell))}.hero-film-play:focus-visible{outline:3px solid var(--on-shell);outline-offset:2px;box-shadow:0 0 0 2px var(--ink)}:global(.shell-header.condensed) .hero-film-link{display:none}
</style>
