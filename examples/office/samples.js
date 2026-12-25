// One small story told in four formats: planning a neighborhood market.
export const samples = [
  {kind:'write',name:'Market plan.md',detail:'A document with a list, table and chart',text:`# Harbor Market

A Saturday market on the old ferry pier, with **forty stalls**, live music and food from the neighborhood. We open on *May 2*.

## Before we open

- [x] Permit for the pier
- [x] Insurance
- [ ] Confirm the last six stalls
- [ ] Print the map and signs

## Who is coming

| Stall | Count | Fee |
| --- | ---: | ---: |
| Food and coffee | 14 | $90 |
| Produce | 11 | $60 |
| Crafts | 12 | $45 |
| Repair café | 3 | $0 |

Food stalls pay more because they use power and water. The [stall guide](https://example.com/stalls) explains the sizes.

## Expected visitors

\`\`\`chart
type: line
,Dry,Rain
May,1800,700
June,2400,950
July,3100,1300
August,2900,1250
September,2200,900
\`\`\`

> Keep the middle of the pier open. People need somewhere to stop and eat.

1. Vendors arrive at 7:00
2. Cars leave the pier by 8:30
3. Doors open at 9:00
`},
  {kind:'grid',name:'Market budget.grid',detail:'A workbook with formulas and a chart',text:JSON.stringify({grid:1,active:0,sheets:[
    {name:'Season',freeze:{r:1,c:0},widths:{A:18,B:11,C:11,D:11,E:11,F:12,G:10},charts:[{type:'column',title:'Profit by month',range:{c0:0,r0:11,c1:5,r1:12}}],cells:{
      A1:{v:'Month',b:true},B1:{v:'May',b:true,al:'end'},C1:{v:'June',b:true,al:'end'},D1:{v:'July',b:true,al:'end'},E1:{v:'August',b:true,al:'end'},F1:{v:'September',b:true,al:'end'},G1:{v:'Trend',b:true},
      A2:'Visitors',...Object.fromEntries(['1800','2400','3100','2900','2200'].map((v,i) => ['BCDEF'[i]+2,{v,n:'comma'}])),G2:'=SPARK(B2:F2)',
      A3:'Stall fees',...Object.fromEntries([...'BCDEF'].map(c => [c+3,{v:'=Stalls!$D$6',n:'currency',d:0}])),
      A4:'Spend per visitor',...Object.fromEntries([...'BCDEF'].map(c => [c+4,{v:'0.35',n:'currency',d:2}])),
      A5:'Donations',...Object.fromEntries([...'BCDEF'].map(c => [c+5,{v:`=${c}2*${c}4`,n:'currency',d:0}])),
      A6:{v:'Income',b:true},...Object.fromEntries([...'BCDEF'].map(c => [c+6,{v:`=${c}3+${c}5`,n:'currency',d:0,b:true,fill:2}])),
      A7:'Pier rent',...Object.fromEntries([...'BCDEF'].map(c => [c+7,{v:'1200',n:'currency',d:0}])),
      A8:'Music',...Object.fromEntries(['600','600','900','900','600'].map((v,i) => ['BCDEF'[i]+8,{v,n:'currency',d:0}])),
      A9:'Staff',...Object.fromEntries([...'BCDEF'].map(c => [c+9,{v:`=ROUNDUP(${c}2/400,0)*85`,n:'currency',d:0}])),
      A10:{v:'Costs',b:true},...Object.fromEntries([...'BCDEF'].map(c => [c+10,{v:`=SUM(${c}7:${c}9)`,n:'currency',d:0,b:true,fill:4}])),
      A12:{v:'',b:true},...Object.fromEntries([...'BCDEF'].map(c => [c+12,{v:`=${c}1`,b:true,al:'end'}])),
      A13:{v:'Profit',b:true},...Object.fromEntries([...'BCDEF'].map(c => [c+13,{v:`=${c}6-${c}10`,n:'currency',d:0,b:true}])),G13:'=SPARK(B13:F13)',
      A15:'Season profit',B15:{v:'=SUM(B13:F13)',n:'currency',d:0,b:true},
    }},
    {name:'Stalls',freeze:{r:1,c:0},widths:{A:18},charts:[],cells:{
      A1:{v:'Stall',b:true},B1:{v:'Count',b:true,al:'end'},C1:{v:'Fee',b:true,al:'end'},D1:{v:'Total',b:true,al:'end'},
      A2:'Food and coffee',B2:'14',C2:{v:'90',n:'currency',d:0},D2:{v:'=B2*C2',n:'currency',d:0},A3:'Produce',B3:'11',C3:{v:'60',n:'currency',d:0},D3:{v:'=B3*C3',n:'currency',d:0},
      A4:'Crafts',B4:'12',C4:{v:'45',n:'currency',d:0},D4:{v:'=B4*C4',n:'currency',d:0},A5:'Repair café',B5:'3',C5:{v:'0',n:'currency',d:0},D5:{v:'=B5*C5',n:'currency',d:0},
      A6:{v:'Total',b:true},B6:{v:'=SUM(B2:B5)',b:true},D6:{v:'=SUM(D2:D5)',n:'currency',d:0,b:true},
    }}]})},
  {kind:'deck',name:'Market pitch.deck',detail:'Six slides with notes',text:`---
deck: 1
title: Harbor Market
theme: midnight
transition: wipe
---

# Harbor Market

Forty stalls on the old ferry pier

???
Start with the photo of the empty pier. Ask who remembers the ferry.

---

<!-- build: on -->

# Why the pier

- It has been empty since the ferry stopped
- Two bus lines end at the gate
- **6,000 people** live within ten minutes on foot

???
Give people a moment with the last number.

---

# A season of Saturdays

\`\`\`chart
type: column
May,1800
June,2400
July,3100
August,2900
September,2200
\`\`\`

---

# What we need

- One permit for the season
- Power for fourteen stalls
- A crossing at the gate

|||

| Item | Cost |
| --- | ---: |
| Pier rent | $6,000 |
| Music | $3,600 |
| Signs | $400 |

---

<!-- layout: center -->

> The market gave us a reason to walk down to the water again.

A neighbor, after the trial weekend

---

# See you in May
`},
  {kind:'base',name:'Market vendors.db',detail:'Linked tables and a saved view',setup:`
    CREATE TABLE areas (id INTEGER PRIMARY KEY, name TEXT NOT NULL, power BOOLEAN NOT NULL DEFAULT 0);
    INSERT INTO areas VALUES (1,'North rail',1),(2,'Boathouse',1),(3,'Sunny side',0),(4,'Gate',0);
    CREATE TABLE vendors (id INTEGER PRIMARY KEY, name TEXT NOT NULL, sells TEXT, area INTEGER REFERENCES areas(id), fee REAL, paid BOOLEAN DEFAULT 0, since DATE);
    INSERT INTO vendors (name, sells, area, fee, paid, since) VALUES
      ('Tidewater Coffee','Coffee',1,90,1,'2026-01-14'),('Lena''s Pierogi','Hot food',1,90,1,'2026-01-20'),('Three Hens','Eggs and greens',3,60,0,'2026-01-22'),
      ('Blue Door Bakery','Bread',1,90,1,'2026-01-25'),('Orchard Lane','Apples and cider',3,60,1,'2026-02-02'),('Knot Shop','Rope and canvas bags',2,45,0,'2026-02-03'),
      ('Second Spin','Bicycle repair',4,0,1,'2026-02-08'),('Marrow and Vine','Squash and beans',3,60,0,'2026-02-11'),('Clay and Salt','Pottery',2,45,1,'2026-02-15'),
      ('Fern Street Tacos','Hot food',1,90,0,'2026-02-19'),('Paper Boat Press','Prints and cards',2,45,1,'2026-02-24'),('Honest Honey','Honey',3,60,1,'2026-03-01'),
      ('The Mending Table','Clothing repair',4,0,1,'2026-03-04'),('Low Tide Oysters','Oysters',1,90,0,'2026-03-09'),('Juniper Soap','Soap and candles',2,45,1,'2026-03-12');
    CREATE VIEW unpaid AS SELECT v.name, v.fee, a.name AS area FROM vendors v JOIN areas a ON a.id = v.area WHERE NOT v.paid ORDER BY v.fee DESC;`},
];
