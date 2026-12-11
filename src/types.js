// JSDoc typedefs only; no runtime code.
/** @typedef {{x:number,y:number,z:number}} Vec3 */
/** @typedef {{id:number,x:number,z:number}} RoadNode */
/** @typedef {{a:number,b:number,width:number,arterial:boolean}} RoadEdge */
/** @typedef {{id:number,x:number,z:number,w:number,d:number,district:'downtown'|'residential'|'industrial'|'harbour'|'park'}} Block */
/** @typedef {{id:number,block:number,x:number,z:number,w:number,d:number,h:number,style:'house'|'apartment'|'tower'|'warehouse'}} Building */
/** @typedef {{seed:number,size:number,waterLevel:number,roadNodes:RoadNode[],roadEdges:RoadEdge[],blocks:Block[],buildings:Building[],heightAt:(x:number,z:number)=>number}} CityLayout */
export {};
