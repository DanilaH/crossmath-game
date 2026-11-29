// Inverse of the explicit PT01 CSS-pixel contract, independent of product imports.
export function fingerForGhost(point,start){
 const capped=point.y+88;
 const y=start.y-capped>=44/.35?capped:(point.y+44+.35*start.y)/1.35;
 return {x:point.x,y:y>start.y?point.y+44:y};
}
