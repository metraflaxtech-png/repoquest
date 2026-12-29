#!/usr/bin/env python3
"""Draw the RepoQuest wordmark and an original pixel-art landscape."""
from pathlib import Path

# Layout is deliberately a logo illustration, not a screenshot of gameplay.
W, H = 240, 60
pieces = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W*5}" height="{H*5}" viewBox="0 0 {W} {H}" shape-rendering="crispEdges" role="img" aria-labelledby="title desc">',
          '<title id="title">RepoQuest</title><desc id="desc">Pixel wordmark above a small original village and forest landscape.</desc>']
def rect(x, y, w, h, color):
    pieces.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{color}"/>')
def poly(points, color):
    pieces.append(f'<polygon points="{points}" fill="{color}"/>')
rect(0, 0, W, H, "#111c2b")
rect(1, 1, W-2, H-2, "#1b2b3b")
rect(2, 2, W-4, H-4, "#162635")
# distant mountain ridges
poly("2,37 2,28 17,19 27,28 39,16 52,27 69,21 82,35 112,30 126,38 156,20 174,29 190,14 208,26 224,20 238,33 238,58 2,58", "#29404b")
poly("2,40 2,34 17,28 34,36 48,26 65,37 82,30 94,40 125,34 152,37 169,30 182,39 197,30 213,39 229,30 238,36 238,58 2,58", "#35524e")
rect(2,42,236,16,"#35574b")
rect(2,47,236,11,"#40624d")
# river winding right side
for x,y,w,h in [(190,41,16,3),(186,44,17,3),(182,47,18,3),(186,50,21,3),(197,53,20,5)]:
    rect(x,y,w,h,"#285966"); rect(x+2,y,w-4,1,"#57a8ab")
# stepping path
for x,y,w in [(2,52,20),(20,50,24),(42,48,21),(61,46,26),(86,48,22),(107,50,19),(126,49,21),(147,48,18),(165,50,18),(208,50,30)]:
    rect(x,y,w,3,"#9b8056");rect(x,y,w,1,"#c9a969")
# pixel trees
def tree(x,y, dark="#22402d", light="#4b7550"):
    rect(x+3,y+10,2,5,"#745740")
    rect(x+3,y,2,2,light);rect(x+2,y+2,4,3,light);rect(x,y+5,8,3,dark);rect(x+1,y+8,6,3,dark)
    rect(x+2,y+5,4,2,light)
for x,y in [(5,32),(24,34),(39,29),(52,35),(74,33),(155,31),(166,35),(219,33),(229,27)]: tree(x,y)
# towers, village and tiny windows
def house(x,y,w=13,roof="#a35b45"):
    rect(x+1,y+5,w-2,10,"#c0a57b")
    rect(x,y+4,w,2,"#613c37")
    for i in range(4): rect(x+2+i,y+3-i,w-4-2*i if w-4-2*i>0 else 1,1,roof)
    rect(x+w//2-1,y+10,3,5,"#5c4d39");rect(x+3,y+8,2,2,"#f9d88a")
house(87,33,13);house(105,34,12,"#5d8b8f")
rect(130,30,10,19,"#8a8fa2");rect(128,28,14,3,"#6b5376");rect(130,25,10,3,"#9c6ca3")
rect(132,34,2,3,"#f9d88a");rect(136,34,2,3,"#f9d88a")
rect(134,43,2,6,"#4e4153")
# small adventurer, shadow and compass-shaped diamond
rect(119,50,6,1,"#263b33");rect(121,46,3,3,"#e7b67b");rect(120,45,5,1,"#c9a969");rect(120,49,5,3,"#487d8f");rect(120,52,2,2,"#1b2735");rect(124,52,2,2,"#1b2735")
rect(216,5,5,5,"#213c4b");rect(218,4,1,7,"#d7b46a");rect(215,7,7,1,"#d7b46a");rect(218,7,1,1,"#f7e3a5")
# 5x7 lettering: uppercase pixel font, hand drawn.
glyphs = {
"R":["11110","10001","10001","11110","10100","10010","10001"],
"E":["11111","10000","10000","11110","10000","10000","11111"],
"P":["11110","10001","10001","11110","10000","10000","10000"],
"O":["01110","10001","10001","10001","10001","10001","01110"],
"Q":["01110","10001","10001","10001","10101","10010","01101"],
"U":["10001","10001","10001","10001","10001","10001","01110"],
"S":["01111","10000","10000","01110","00001","00001","11110"],
"T":["11111","00100","00100","00100","00100","00100","00100"],
}
word="REPOQUEST"; scale=3; x0=(W-(len(word)*6-1)*scale)//2
# shadow for readable title
for dx,dy,c in [(1,2,"#0b1420"),(0,0,"#f7d98a")]:
    for i,char in enumerate(word):
        for yy,row in enumerate(glyphs[char]):
            for xx,value in enumerate(row):
                if value=="1": rect(x0+i*6*scale+xx*scale+dx,8+yy*scale+dy,scale,scale,c)
# inner border and little stars
for x,y in [(8,8),(20,12),(225,12),(231,6),(7,22)]:
    rect(x,y,1,3,"#d6ba7b");rect(x-1,y+1,3,1,"#d6ba7b")
rect(1,1,238,1,"#50645c");rect(1,58,238,1,"#50645c")
rect(1,1,1,58,"#50645c");rect(238,1,1,58,"#50645c")
pieces.append("</svg>")
Path(__file__).with_name("banner.svg").write_text("\n".join(pieces)+"\n",encoding="utf-8")
