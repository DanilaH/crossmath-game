/** Own paper / brass glyphs. IDs and reward policy belong to config, never artwork. */
export const achievementGlyphs:Readonly<Record<string,string>>={
  first:'M7 5h14v22H7z M10 10h8 M10 15l3 3 5-6',
  bench:'M4 17h24 M7 17v10 M25 17v10 M10 8l9 9 M8 6l4 4 M21 6l-3 5 3 3 5-5',
  journey:'M5 10h18v18H5z M9 6h18v18 M12 3h17v17',
  hundred:'M9 6h14v19H9z M5 10Q0 18 8 26 M27 10q5 8-3 16',
  daily3:'M5 7h22v21H5z M5 13h22 M11 4v6 M21 4v6 M12 18h8l-5 4 5 2h-8',
  daily12:'M5 7h22v21H5z M5 13h22 M11 4v6 M21 4v6 M10 18l3-2v9 M18 18q7-4 6 1l-6 6h7',
  set3:'M5 4h22v24H5z M9 9l2 2 3-4 M17 9h6 M9 17l2 2 3-4 M17 17h6 M9 24l2 2 3-4 M17 24h6',
  run3:'M3 6h8v8H3z M12 19h8v8h-8z M21 4h8v8h-8z M7 14v9h5 M20 23h5V12',
  firstcard:'M6 25h20 M10 21h12v4 M14 5h4v16 M10 9h12 M10 16h12',
  shelf:'M3 14h26 M3 28h26 M6 5v9 M12 4v10 M20 18v10 M26 18v10 M5 19h8v9',
  rank5:'M16 3l4 8 9 1-7 7 2 10-8-5-8 5 2-10-7-7 9-1z M12 12l4 9 4-9',
  gallery:'M4 5h24v24H4z M4 23h24 M10 10v10 M7 14h6 M20 9v11 M17 13h6',
};
export function achievementIcon(id:string,earned:boolean):HTMLElement {
 const frame=document.createElement('span');frame.className='achievement-art'+(earned?' earned':' locked');frame.dataset.achievementIcon=id;frame.setAttribute('aria-hidden','true');
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 32 32');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',achievementGlyphs[id]??achievementGlyphs.first!);svg.append(path);
 if(id==='journey'||id==='hundred'){const number=document.createElementNS(svg.namespaceURI,'text');number.setAttribute('x','16');number.setAttribute('y','20');number.setAttribute('text-anchor','middle');number.setAttribute('fill','currentColor');number.setAttribute('stroke','none');number.setAttribute('font-size',id==='journey'?'9':'7');number.setAttribute('font-family','Rubik,sans-serif');number.setAttribute('font-weight','800');number.textContent=id==='journey'?'50':'100';svg.append(number);}
 frame.append(svg);
 if(!earned){const lock=document.createElement('span');lock.className='badge-lock goal-lock';frame.append(lock);}return frame;
}
