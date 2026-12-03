// Names describe currently retained resources, never a snapshot of deleted data.
// The activity space must own the target; hosted joins also match the household.
export function activityNameJoins(hosted=false){
 const scope=(alias:string)=>hosted?` AND ${alias}.household_id=a.household_id`:'';
 return `LEFT JOIN entries e ON e.id=a.target AND e.owner=a.space${scope('e')} AND (a.action LIKE '% /api/entries/%' OR a.action LIKE '% /api/trash/%' OR a.action LIKE '% /api/folders' OR a.action LIKE '% /api/uploads/%/complete' OR a.action LIKE '% /api/received/%/items/%' OR a.action LIKE '% /api/operations/previews/%/retry') LEFT JOIN albums b ON b.id=a.target AND b.owner=a.space${scope('b')} AND a.action LIKE '% /api/albums%'`;
}
