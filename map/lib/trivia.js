/* 준준 상식 퀴즈 — 지도와 앱이 같이 씀. JJTrivia.open({cat:'an'}) / JJTrivia.daily() / JJTrivia.state() */
(()=>{const CAT={kr:['🇰🇷','우리나라'],w:['🌍','세계'],an:['🦁','동물'],se:['🐟','바다와 참치'],sc:['🔬','과학'],hi:['🏯','역사'],li:['🎈','생활·음식']};
/* 분야|난이도(1 쉬움 2 보통 3 어려움)|문제|정답|오답/오답/오답|풀이 */
const RAW=`kr|1|남한에서 가장 높은 산은?|한라산|지리산/설악산/덕유산|한라산은 1,947m예요. 꼭대기에는 백록담이 있어요.
kr|2|남한에서 가장 긴 강은?|낙동강|한강/금강/영산강|강원도 태백에서 시작해 부산까지 500km 넘게 흘러요.
kr|1|우리나라에서 가장 동쪽에 있는 섬은?|독도|울릉도/제주도/거제도|독도는 울릉도에서 약 87km 떨어져 있어요.
kr|1|우리나라에서 가장 남쪽에 있는 섬은?|마라도|가파도/우도/추자도|제주도에서 배를 타고 가요. 걸어서 한 시간이면 한 바퀴 돌아요.
kr|2|우리나라에서 두 번째로 큰 섬은?|거제도|강화도/진도/울릉도|첫 번째는 제주도예요. 거제도는 큰 배를 만드는 조선소로 유명해요.
kr|1|제주도에 많다고 하는 세 가지, '삼다'가 아닌 것은?|강|돌/바람/여자|제주는 빗물이 땅속으로 스며들어 늘 물이 흐르는 강이 드물어요.
kr|1|한글날은 언제일까?|10월 9일|3월 1일/8월 15일/10월 3일|세종대왕이 훈민정음을 세상에 알린 것을 기념하는 날이에요.
kr|1|광복절은 언제일까?|8월 15일|3월 1일/6월 6일/10월 9일|1945년 8월 15일, 나라를 되찾은 날이에요.
kr|1|개천절은 무엇을 기념하는 날일까?|단군이 고조선을 세운 날|한글을 만든 날/독립을 외친 날/헌법을 만든 날|개천은 '하늘이 열렸다'는 뜻이에요.
kr|1|만 원 지폐에 그려진 사람은?|세종대왕|이순신 장군/신사임당/율곡 이이|뒷면에는 천체를 관측하던 혼천의가 있어요.
kr|1|오만 원 지폐에 그려진 사람은?|신사임당|유관순/선덕여왕/허난설헌|신사임당은 오천 원에 그려진 율곡 이이의 어머니예요.
kr|2|천 원 지폐에 그려진 사람은?|퇴계 이황|율곡 이이/정약용/세종대왕|이황은 안동 도산서원에서 제자들을 가르쳤어요.
kr|1|100원 동전에 그려진 사람은?|이순신 장군|세종대왕/강감찬 장군/퇴계 이황|임진왜란 때 바다를 지킨 장군이에요.
kr|1|남대문의 진짜 이름은?|숭례문|흥인지문/광화문/독립문|'예의를 높인다'는 뜻이에요.
kr|2|동대문의 진짜 이름은?|흥인지문|숭례문/돈의문/숙정문|서울 네 대문 가운데 이름이 네 글자인 유일한 문이에요.
kr|2|태극기 네 모서리의 검은 무늬를 부르는 말은?|건곤감리|동서남북/춘하추동/매난국죽|하늘, 땅, 물, 불을 뜻해요.
kr|1|우리나라 꽃은?|무궁화|진달래/벚꽃/개나리|여름부터 가을까지 백 일 가까이 이어서 피어요.
kr|2|애국가를 작곡한 사람은?|안익태|홍난파/윤극영/윤이상|1930년대에 외국에서 지내며 만들었어요.
kr|2|울릉도는 어느 도에 속할까?|경상북도|강원특별자치도/경상남도/제주특별자치도|독도도 경상북도 울릉군이에요.
kr|2|서해안에 갯벌이 넓게 펼쳐지는 가장 큰 이유는?|밀물과 썰물의 높이 차가 커서|바닷물이 따뜻해서/파도가 세서/섬이 없어서|바닥이 완만하고 물 높이 차가 커서 물이 빠지면 넓게 드러나요.
kr|2|해녀가 물 위로 올라와 내쉬는 휘파람 같은 숨소리는?|숨비소리|메아리/뱃고동/물마루|오래 참았던 숨을 한 번에 내쉬는 소리예요.
kr|1|방바닥을 따뜻하게 데우는 우리나라 전통 난방은?|온돌|벽난로/화로/다다미|아궁이에 불을 때면 뜨거운 기운이 방바닥 밑을 지나가요.
kr|2|경부고속도로가 잇는 두 도시는?|서울과 부산|서울과 강릉/대전과 광주/인천과 목포|1970년에 모두 이어졌어요.
kr|3|경복궁, 창덕궁 등 서울의 궁궐 가운데 유네스코 세계유산은?|창덕궁|경복궁/덕수궁/창경궁|자연 지형을 살려 지은 점을 인정받아 1997년에 올랐어요.
kr|3|유네스코 인류무형문화유산에 오른 우리 음식 문화는?|김장 문화|떡국 먹기/비빔밥 비비기/삼겹살 굽기|2013년에 이름을 올렸어요.
kr|3|한강과 만나는 두 강이 있는 '두물머리'의 두 강은?|북한강과 남한강|한탄강과 임진강/금강과 섬진강/안양천과 중랑천|양평에 있어요. 덕소에서도 가까워요.
kr|2|강원도 평창에서 겨울 올림픽이 열린 해는?|2018년|2002년/2010년/2014년|1988년 서울 여름 올림픽에 이어 두 번째 올림픽이었어요.
w|1|세계에서 땅이 가장 넓은 나라는?|러시아|캐나다/중국/미국|한국의 약 170배예요. 나라 안에서도 시간이 열 시간이나 차이 나요.
w|1|세계에서 가장 작은 나라는?|바티칸 시국|모나코/나우루/싱가포르|이탈리아 로마 안에 있어요. 교황이 사는 나라예요.
w|1|세계에서 가장 높은 산은?|에베레스트산|백두산/후지산/킬리만자로산|높이가 8,848m쯤 돼요. 네팔과 중국 사이에 있어요.
w|1|세계에서 가장 넓은 바다는?|태평양|대서양/인도양/북극해|지구의 모든 땅을 합친 것보다 넓어요.
w|2|아프리카에서 가장 긴 강은?|나일강|콩고강/니제르강/아마존강|이집트 문명이 이 강가에서 시작됐어요.
w|1|에펠탑이 있는 도시는?|파리|런던/로마/베를린|1889년 만국박람회 때 세웠어요. 여름에는 쇠가 늘어나 조금 더 커져요.
w|2|뉴욕의 자유의 여신상을 선물한 나라는?|프랑스|영국/이탈리아/독일|미국 독립 100주년을 축하하는 선물이었어요.
w|2|호주의 수도는?|캔버라|시드니/멜버른/브리즈번|시드니와 멜버른이 서로 수도를 하겠다고 해서 그 사이에 새 도시를 만들었어요.
w|2|캐나다의 수도는?|오타와|토론토/밴쿠버/몬트리올|가장 큰 도시는 토론토지만 수도는 오타와예요.
w|3|브라질의 수도는?|브라질리아|상파울루/리우데자네이루/살바도르|하늘에서 보면 비행기 모양으로 계획해 만든 도시예요.
w|3|튀르키예의 수도는?|앙카라|이스탄불/이즈미르/안탈리아|가장 큰 도시 이스탄불은 유럽과 아시아에 걸쳐 있어요.
w|2|가나의 수도는?|아크라|테마/쿠마시/나이로비|기니만 바닷가에 있어요. 옆 도시 테마에는 참치 배가 드나드는 큰 항구가 있어요.
w|1|국기에 빨간 단풍잎이 있는 나라는?|캐나다|일본/스위스/덴마크|캐나다에서는 단풍나무 수액으로 메이플 시럽을 만들어요.
w|3|국기가 네모가 아닌 나라는?|네팔|스위스/부탄/카타르|세모 두 개를 이어 붙인 모양이에요. 히말라야 산을 닮았어요.
w|2|잉카 사람들이 산꼭대기에 세운 도시 마추픽추가 있는 나라는?|페루|멕시코/칠레/브라질|해발 약 2,400m에 있어요.
w|2|인도의 타지마할은 무엇일까?|왕비를 위한 무덤|임금이 살던 궁전/기도하는 절/왕의 별장|황제 샤자한이 먼저 떠난 왕비를 그리워하며 지었어요.
w|2|커다란 돌 얼굴 모아이가 서 있는 섬은?|이스터섬|하와이섬/발리섬/산토리니섬|칠레 땅이지만 육지에서 3,500km 넘게 떨어져 있어요.
w|1|물 위의 도시 베네치아에서 타는 길쭉한 배는?|곤돌라|카누/뗏목/요트|뱃사공이 노 하나로 저어요.
w|2|나라가 가장 많은 대륙은?|아프리카|유럽/아시아/남아메리카|유엔에 가입한 나라만 54개예요.
w|1|주인인 나라가 없고 과학 기지만 있는 대륙은?|남극|오세아니아/북아메리카/아프리카|우리나라도 세종기지와 장보고기지를 두고 있어요.
w|3|나라 이름이 '적도'라는 뜻인 나라는?|에콰도르|콜롬비아/케냐/싱가포르|스페인 말로 적도를 에콰도르라고 해요. 만타는 이 나라의 참치 항구예요.
w|2|태국 사람들이 두 손을 모아 하는 인사는?|와이|나마스테/알로하/봉주르|어른께는 손끝을 더 높이 올려요.
w|2|런던의 큰 시계탑에 걸린 종의 이름은?|빅 벤|빅 톰/리틀 존/골든 벨|탑의 이름은 엘리자베스 타워이고, 빅 벤은 그 안의 종이에요.
w|2|바르셀로나의 사그라다 파밀리아 성당을 설계한 사람은?|가우디|피카소/다빈치/미켈란젤로|1882년에 짓기 시작해 100년 넘게 지었어요.
w|3|시드니 오페라하우스를 설계한 사람의 나라는?|덴마크|호주/영국/핀란드|건축가 이름은 예른 웃손이에요.
w|3|네덜란드에서 땅을 넓히려고 바닷물을 막아 만든 땅은?|폴더|피오르/사바나/델타|나라 땅의 4분의 1쯤이 바다보다 낮아요.
w|2|피사의 사탑이 기울어진 이유는?|땅이 물러서|바람이 세서/일부러 기울게 지어서/지진이 나서|짓는 도중에 이미 기울기 시작했어요.
an|1|땅에서 가장 빨리 달리는 동물은?|치타|사자/타조/말|아주 짧은 시간 동안 시속 100km 가까이 달려요.
an|1|지구에서 가장 큰 동물은?|대왕고래|아프리카코끼리/향유고래/고래상어|몸길이가 30m 가까이 돼요. 공룡보다도 무거워요.
an|2|기린의 목뼈는 몇 개일까?|7개|14개/25개/100개|사람과 똑같아요. 뼈 하나하나가 아주 길 뿐이에요.
an|2|문어의 심장은 몇 개일까?|3개|1개/2개/8개|두 개는 아가미로, 하나는 온몸으로 피를 보내요. 피는 파란색이에요.
an|1|판다가 가장 많이 먹는 것은?|대나무|고기/당근/나뭇잎|하루에 10kg 넘게 먹고 하루의 절반을 먹는 데 써요.
an|2|북극곰의 털을 깎으면 피부는 무슨 색일까?|검은색|흰색/분홍색/노란색|검은 피부는 햇볕을 잘 받아들여 몸을 따뜻하게 해요.
an|1|세상에서 가장 큰 새는?|타조|독수리/펭귄/두루미|날지는 못하지만 시속 60km 넘게 달려요.
an|2|야생 펭귄이 살지 않는 곳은?|북극|남극/남아프리카/갈라파고스|펭귄은 거의 모두 남반구에 살아요. 북극곰과 만날 일이 없어요.
an|2|낙타 혹 속에 들어 있는 것은?|지방|물/피/공기|먹을 것이 없을 때 지방을 에너지로 바꿔 써요.
an|1|박쥐는 무엇에 속할까?|젖먹이 동물|새/곤충/파충류|스스로 날 수 있는 유일한 젖먹이 동물이에요.
an|2|돌고래는 어떻게 숨을 쉴까?|머리 위 숨구멍으로|아가미로/피부로/입으로만|폐로 숨을 쉬어서 물 위로 자주 올라와요.
an|1|홍학이 분홍색인 까닭은?|먹이 속 색소 때문에|햇볕에 타서/태어날 때부터/털갈이를 해서|새끼는 회색이에요. 새우와 조류를 먹으며 점점 분홍빛이 돼요.
an|2|크레스티드 게코의 꼬리는 떨어지면 어떻게 될까?|다시 자라지 않는다|한 달이면 자란다/두 개로 자란다/더 길게 자란다|다른 도마뱀붙이와 달리 다시 나지 않아요. 꼬리가 없어도 잘 살아요.
an|2|도마뱀붙이가 유리벽을 기어오르는 비결은?|발바닥의 아주 가는 털|끈적한 침/빨판/날카로운 발톱|눈에 안 보일 만큼 가는 털이 벽에 바짝 붙어요.
an|2|거북에게 없는 것은?|이빨|혀/꼬리/심장|단단한 부리로 먹이를 잘라 먹어요.
an|3|많은 거북의 암수를 정하는 것은?|알을 품은 땅의 온도|엄마 거북의 나이/달의 모양/먹이의 종류|바다거북은 모래가 따뜻할수록 암컷이 많이 태어나요.
an|1|거미의 다리는 몇 개일까?|8개|6개/10개/12개|곤충은 6개예요. 그래서 거미는 곤충이 아니에요.
an|2|꿀벌이 꽃이 있는 곳을 친구에게 알리는 방법은?|춤을 춘다|노래를 한다/색을 바꾼다/발자국을 남긴다|8자 모양 춤으로 방향과 거리를 알려 줘요.
an|3|나비는 무엇으로 맛을 볼까?|발|날개/눈/배|잎에 앉기만 해도 알을 낳을 만한 풀인지 알아요.
an|2|새끼를 배주머니에 넣어 키우는 수컷은?|해마|상어/오징어/돌고래|암컷이 알을 넣어 주면 수컷이 품었다가 낳아요.
an|2|알을 낳는 젖먹이 동물은?|오리너구리|캥거루/코알라/수달|호주에 살아요. 오리 같은 부리와 비버 같은 꼬리가 있어요.
an|2|호랑이 털을 모두 깎으면 줄무늬는?|피부에도 있다|사라진다/점무늬가 된다/더 굵어진다|줄무늬는 호랑이마다 달라요. 사람의 지문 같아요.
an|2|올빼미가 고개를 크게 돌리는 까닭은?|눈알을 굴리지 못해서|목이 아파서/귀가 없어서/잠이 와서|좌우로 270도까지 돌려요.
an|3|상어의 뼈는 무엇으로 되어 있을까?|물렁뼈|단단한 뼈/조개껍데기/이빨과 같은 것|사람의 귀와 코끝도 물렁뼈예요. 가벼워서 헤엄치기 좋아요.
an|1|캥거루가 새끼를 넣어 다니는 곳은?|배에 있는 주머니|등/꼬리/입속|갓 태어난 새끼는 콩알만 해요.
an|2|벌새만 할 수 있는 날기 재주는?|뒤로 날기|물속에서 날기/거꾸로 자기/소리 없이 날기|1초에 수십 번 날갯짓을 해요.
an|2|코끼리가 큰 귀를 펄럭이는 가장 큰 이유는?|몸의 열을 식히려고|날아오르려고/소리를 내려고/벌레를 먹으려고|귀에 핏줄이 많아서 부채질하면 피가 식어요.
an|1|아기 개구리를 부르는 말은?|올챙이|송사리/굼벵이/번데기|뒷다리가 먼저 나오고 앞다리가 나중에 나와요.
an|1|소의 새끼를 부르는 말은?|송아지|망아지/강아지/병아리|망아지는 말의 새끼예요.
an|3|카피바라는 무엇에 속할까?|쥐 무리|곰 무리/돼지 무리/개 무리|세상에서 가장 큰 설치류예요. 헤엄도 잘 쳐요.
se|1|참치 통조림에 가장 많이 쓰는 참치는?|가다랑어|참다랑어/돛새치/고등어|몸집이 작고 수가 많아요. 배 옆에 줄무늬가 있어요.
se|2|참다랑어가 다른 물고기와 다른 점은?|체온이 바닷물보다 높다|눈이 없다/민물에서 산다/뼈가 없다|몸이 따뜻해서 차가운 바다에서도 빠르게 헤엄쳐요.
se|2|참치가 잠잘 때도 헤엄치는 까닭은?|멈추면 숨쉬기 어려워서|무서워서/배가 고파서/물이 차가워서|입을 벌리고 나아가야 아가미로 물이 지나가요.
se|3|영어로 'bigeye tuna'라고 하는 참치는?|눈다랑어|황다랑어/날개다랑어/참다랑어|이름처럼 눈이 커요. 깊은 바다에서도 먹이를 잘 봐요.
se|3|영어로 'yellowfin tuna'라고 하는 참치는?|황다랑어|눈다랑어/가다랑어/백다랑어|지느러미가 노란색이에요.
se|3|연승(롱라인) 어업은 무엇으로 고기를 잡을까?|낚시를 많이 단 긴 줄|커다란 자루 그물/작살/통발|줄 길이가 100km를 넘기도 해요. 눈다랑어와 황다랑어를 많이 잡아요.
se|3|선망 어업은 어떻게 고기를 잡을까?|그물로 무리를 둘러싸서|한 마리씩 낚아서/바다 밑을 긁어서/작살을 던져서|그물 아래쪽을 주머니처럼 조여요. 가다랑어를 많이 잡아요.
se|2|오징어잡이 배가 밤에 불을 환하게 켜는 이유는?|오징어가 불빛에 모여서|배를 꾸미려고/졸리지 않으려고/상어를 쫓으려고|그 불빛은 우주에서도 보일 만큼 밝아요.
se|1|오징어의 다리는 모두 몇 개일까?|10개|8개/6개/12개|짧은 다리 8개와 긴 더듬이다리 2개예요.
se|1|문어의 다리는 몇 개일까?|8개|6개/10개/12개|다리마다 빨판이 줄지어 있고, 빨판으로 맛도 느껴요.
se|3|1해리는 몇 미터일까?|1,852m|1,000m/1,609m/2,000m|지구 둘레를 바탕으로 정한 바다의 거리 단위예요.
se|2|배의 빠르기를 나타내는 말은?|노트|마하/마력/데시벨|1노트는 한 시간에 1해리를 가는 빠르기예요.
se|3|밤에 보이는 배의 왼쪽 등은 무슨 색일까?|빨간색|초록색/파란색/노란색|오른쪽은 초록색이에요. 색을 보면 배가 어디로 가는지 알아요.
se|2|배의 뒷부분을 부르는 말은?|선미|선수/갑판/돛대|앞부분은 선수, 또는 이물이라고 해요.
se|3|오징어가 많이 잡히는 포클랜드 제도는 어느 바다에 있을까?|남대서양|북태평양/인도양/북극해|남아메리카 아르헨티나 동쪽에 있어요.
se|2|산호는 무엇일까?|동물|식물/돌/버섯|아주 작은 산호충이 모여 단단한 집을 지은 거예요.
se|2|연어가 알을 낳으러 가는 곳은?|자기가 태어난 강|깊은 바다/북극/산호초|냄새를 기억해서 찾아간다고 해요.
se|3|뱀장어가 알을 낳는 곳은?|깊은 바다|논/호수/강 상류|연어와 반대예요. 강에서 살다가 먼바다로 가서 알을 낳아요.
se|2|눈이 왼쪽에 몰려 있는 물고기는?|광어(넙치)|도다리/고등어/갈치|'좌광우도'라고 외워요. 도다리는 오른쪽이에요.
se|3|바닷속에서 갈치가 쉬는 자세는?|몸을 세우고 있다|뒤집혀 있다/둥글게 만다/모래에 눕는다|머리를 위로 하고 꼿꼿이 서 있어요.
se|1|김은 무엇으로 만들까?|바다에서 자라는 해조류|나뭇잎/조개/생선 껍질|종이처럼 얇게 펴서 말려요.
se|2|쓰나미가 생기는 가장 흔한 까닭은?|바다 밑 지진|태풍/보름달/고래|먼바다에서는 비행기만큼 빨라요.
se|2|세계에서 가장 깊은 바다가 있는 곳은?|마리아나 해구|동해/지중해/홍해|깊이가 약 11km예요. 에베레스트산을 넣어도 잠겨요.
se|2|바닷물 1kg에 든 소금기는 보통 얼마쯤일까?|35g쯤|1g쯤/100g쯤/300g쯤|강물이 땅의 성분을 녹여 바다로 날라 왔어요.
se|3|남극 바다의 고래와 펭귄이 많이 먹는 작은 동물은?|크릴|멸치/해파리/불가사리|새우를 닮았고, 떼를 지어 살아요.
sc|1|태양계에서 가장 큰 행성은?|목성|지구/토성/해왕성|지구가 1,300개쯤 들어가는 크기예요.
sc|1|멋진 고리로 유명한 행성은?|토성|화성/금성/수성|고리는 얼음과 돌 조각으로 되어 있어요.
sc|1|붉은 행성이라고 부르는 곳은?|화성|목성/금성/천왕성|흙에 녹슨 쇠 성분이 많아서 붉어요.
sc|2|태양에서 가장 가까운 행성은?|수성|금성/지구/화성|그런데 가장 뜨거운 행성은 두 번째인 금성이에요.
sc|2|계절이 바뀌는 까닭은?|지구가 기울어진 채 태양을 돌아서|태양이 커졌다 작아져서/달이 가려서/바람이 바뀌어서|북반구가 여름이면 남반구는 겨울이에요.
sc|1|지구가 스스로 한 바퀴 도는 데 걸리는 시간은?|하루|한 시간/한 달/일 년|그래서 낮과 밤이 생겨요.
sc|2|밀물과 썰물을 일으키는 가장 큰 힘은?|달의 끌어당기는 힘|바람/고래의 움직임/지구의 열|태양도 조금 거들어요.
sc|1|번개와 천둥 중 먼저 알 수 있는 것은?|번개|천둥/항상 동시에/날마다 다르다|빛이 소리보다 훨씬 빨라요.
sc|1|무지개는 언제 잘 보일까?|비 온 뒤 해를 등지고 볼 때|한밤중에/해를 바라볼 때/눈이 올 때|물방울이 햇빛을 여러 색으로 나눠요.
sc|1|식물이 햇빛으로 양분을 만드는 일은?|광합성|소화/발효/증발|이때 산소가 나와요.
sc|2|공기에 가장 많이 들어 있는 것은?|질소|산소/이산화탄소/수소|약 78%예요. 산소는 21%쯤이에요.
sc|2|우리 몸에서 가장 큰 기관은?|피부|간/뇌/심장|어른 피부를 펼치면 이불 한 장쯤 돼요.
sc|2|어른의 뼈는 모두 몇 개쯤일까?|206개|106개/306개/506개|아기 때는 300개쯤인데 자라면서 서로 붙어요.
sc|2|피가 빨간 까닭은 무엇 때문일까?|철이 든 헤모글로빈|먹은 음식 색/비타민/물|산소를 온몸으로 나르는 일을 해요.
sc|1|얼음이 물에 뜨는 이유는?|같은 부피일 때 물보다 가벼워서|차가워서/딱딱해서/투명해서|물은 얼면 부피가 늘어나요.
sc|2|다이아몬드와 연필심은 같은 것으로 되어 있어요. 무엇일까?|탄소|철/유리/소금|늘어선 모양이 달라서 하나는 단단하고 하나는 무르답니다.
sc|2|태양은 무엇일까?|스스로 빛나는 별|행성/위성/혜성|지구에서 가장 가까운 별이에요.
sc|3|광년은 무엇을 나타내는 단위일까?|거리|시간/밝기/무게|빛이 일 년 동안 가는 거리로, 약 9조 5천억 km예요.
sc|2|우주에서 소리가 들리지 않는 까닭은?|소리를 전할 공기가 없어서|너무 추워서/너무 어두워서/귀가 멀어서|소리는 공기나 물 같은 것이 떨려야 전해져요.
sc|1|눈 결정은 대개 어떤 모양일까?|육각형|사각형/삼각형/별 다섯 모|물 알갱이가 여섯 방향으로 붙기 때문이에요.
sc|3|제주도의 검고 구멍 난 돌은?|현무암|화강암/대리암/석회암|용암이 빨리 식으며 가스가 빠져나간 자리예요.
sc|2|달에서 뛰면 지구보다 높이 뛰는 까닭은?|끌어당기는 힘이 약해서|바람이 불어서/땅이 푹신해서/몸이 커져서|달의 중력은 지구의 6분의 1쯤이에요.
sc|3|북극성을 찾을 때 쓰는 별 무리는?|북두칠성|오리온자리/전갈자리/사자자리|국자 끝 두 별 사이 거리의 다섯 배쯤 가면 있어요.
sc|2|자석에 붙는 것은?|쇠못|금반지/알루미늄 캔/유리컵|철, 니켈, 코발트가 자석에 잘 붙어요.
sc|2|손난로를 흔들면 따뜻해지는 까닭은?|안의 쇳가루가 산소와 만나서|전기가 흘러서/물이 끓어서/햇빛을 모아서|쇠가 빠르게 녹슬면서 열이 나요.
sc|3|높은 산에서 밥이 설익기 쉬운 이유는?|물이 100도보다 낮은 온도에서 끓어서|쌀이 얼어서/불이 약해져서/물이 딱딱해져서|기압이 낮으면 물이 더 빨리 끓어요.
hi|1|훈민정음을 만든 임금은?|세종대왕|태조 이성계/정조/광개토대왕|1443년에 만들고 1446년에 널리 알렸어요.
hi|1|고조선을 세웠다고 전해지는 사람은?|단군왕검|주몽/왕건/김유신|곰이 사람이 된 웅녀의 아들이라는 이야기가 전해져요.
hi|1|신라의 수도였던 도시는?|경주|부여/공주/평양|천 년 가까이 수도였어요.
hi|2|고려를 세운 사람은?|왕건|이성계/궁예/최영|918년에 나라를 세웠어요.
hi|1|조선을 세운 사람은?|이성계|왕건/세종대왕/이방원|1392년에 나라를 세우고 한양을 수도로 삼았어요.
hi|2|임진왜란이 일어난 해는?|1592년|1392년/1636년/1910년|'일오구이'로 외우는 사람이 많아요.
hi|2|이순신 장군이 한산도에서 쓴, 학이 날개를 편 모양의 전술은?|학익진|팔진도/배수진/어린진|적을 둥글게 둘러싸고 공격했어요.
hi|2|팔만대장경을 보관하는 절은?|해인사|불국사/통도사/송광사|바람이 잘 통하게 지은 장경판전 덕분에 수백 년 동안 썩지 않았어요.
hi|3|지금 남아 있는 가장 오래된 금속활자 책은?|직지심체요절|훈민정음 해례본/삼국사기/구텐베르크 성서|1377년 청주 흥덕사에서 찍었어요.
hi|2|비의 양을 재던 조선의 발명품은?|측우기|앙부일구/자격루/혼천의|세종 때 만들었어요. 앙부일구는 해시계예요.
hi|2|대동여지도를 만든 사람은?|김정호|김홍도/정약용/장영실|펼치면 세로가 6m가 넘어요.
hi|1|3·1운동이 일어난 해는?|1919년|1592년/1945년/1950년|온 나라에서 독립 만세를 외쳤어요.
hi|2|수원 화성을 지을 때 무거운 돌을 든 기계는?|거중기|측우기/물레방아/풍차|정약용이 도르래를 이용해 만들었어요.
hi|2|고구려의 땅을 크게 넓힌 임금은?|광개토대왕|장수왕/근초고왕/진흥왕|아들 장수왕이 큰 비석을 세워 업적을 새겼어요.
hi|3|공주에서 발견된, 주인이 밝혀진 백제 왕의 무덤은?|무령왕릉|천마총/장군총/서봉총|1971년에 우연히 발견됐어요.
hi|2|고려를 대표하는 푸른빛 도자기는?|고려청자|백자/옹기/분청사기|무늬를 파내고 다른 흙을 채우는 상감 기법이 유명해요.
hi|3|안중근 의사가 이토 히로부미를 저격한 곳은?|하얼빈역|서울역/도쿄역/상하이 공원|1909년 10월 26일의 일이에요.
hi|1|이집트의 피라미드는 무엇일까?|왕의 무덤|시장/감옥/등대|가장 큰 쿠푸왕의 피라미드는 돌 200만 개쯤으로 쌓았어요.
hi|2|사람이 처음 달에 발을 디딘 해는?|1969년|1949년/1989년/2001년|아폴로 11호의 닐 암스트롱이 첫발을 디뎠어요.
hi|2|콜럼버스가 대서양을 건너 아메리카에 닿은 해는?|1492년|1392년/1592년/1776년|처음에는 그곳이 인도인 줄 알았어요.
hi|2|흙으로 만든 병사 수천 명이 무덤을 지키는 황제는?|진시황|칭기즈 칸/나폴레옹/알렉산드로스|중국 시안에 있는 병마용이에요. 얼굴이 모두 달라요.
hi|3|동독과 서독을 나누던 베를린 장벽이 열린 해는?|1989년|1945년/1969년/2002년|이듬해 독일은 하나가 됐어요.
hi|1|서울에서 여름 올림픽이 열린 해는?|1988년|1978년/1998년/2002년|마스코트는 호랑이 호돌이였어요.
hi|1|한국과 일본이 함께 연 월드컵은 몇 년일까?|2002년|1998년/2006년/2010년|우리나라는 4강까지 올라갔어요.
hi|3|화산 폭발로 묻혔다가 다시 발견된 로마의 도시는?|폼페이|아테네/카르타고/트로이|서기 79년 베수비오 화산이 터졌어요.
li|1|불이 났을 때 거는 전화번호는?|119|112/114/131|아픈 사람이 있을 때도 119예요. 112는 경찰이에요.
li|1|불이 나서 연기가 찼을 때 어떻게 나가야 할까?|몸을 낮추고 코와 입을 가린다|뛰어서 나간다/엘리베이터를 탄다/옷장에 숨는다|연기는 위로 올라가서 바닥 쪽 공기가 더 깨끗해요.
li|2|지진으로 집이 흔들릴 때 가장 먼저 할 일은?|탁자 아래에서 머리를 보호한다|엘리베이터를 탄다/창가로 간다/냉장고를 잡는다|흔들림이 멈추면 계단으로 넓은 곳에 나가요.
li|2|두부는 무엇으로 만들까?|콩|쌀/우유/밀가루|콩을 갈아 끓인 물을 굳혀 만들어요.
li|1|초콜릿의 재료가 되는 열매는?|카카오|커피콩/땅콩/코코넛|가나는 세계에서 손꼽히는 카카오 생산국이에요.
li|2|빵을 부풀게 하는 것은?|효모|소금/식초/얼음|효모가 내는 이산화탄소가 반죽 속에 방울을 만들어요.
li|1|추석에 빚어 먹는 떡은?|송편|가래떡/시루떡/인절미|솔잎을 깔고 쪄서 송편이라고 해요.
li|1|동지에 먹는 음식은?|팥죽|떡국/오곡밥/삼계탕|일 년 중 밤이 가장 긴 날이에요.
li|2|정월 대보름에 먹는 밥은?|오곡밥|콩국수/팥죽/비빔밥|부럼을 깨물고 보름달에 소원도 빌어요.
li|1|축구는 한 팀에 몇 명이 뛸까?|11명|9명/7명/13명|골키퍼까지 세어 11명이에요.
li|1|야구는 수비할 때 몇 명이 나갈까?|9명|11명/7명/10명|투수, 포수, 내야수 4명, 외야수 3명이에요.
li|2|마라톤은 얼마나 달릴까?|42.195km|10km/21km/100km|고대 그리스 마라톤 전투 이야기에서 나왔어요.
li|2|피아노 건반은 모두 몇 개일까?|88개|66개/77개/99개|흰 건반 52개와 검은 건반 36개예요.
li|2|가야금의 줄은 전통적으로 몇 개일까?|12줄|4줄/6줄/20줄|거문고는 6줄이에요.
li|2|사물놀이의 네 악기가 아닌 것은?|가야금|꽹과리/장구/징|꽹과리, 징, 장구, 북으로 연주해요.
li|2|윷놀이에서 다섯 칸을 가는 것은?|모|도/걸/윷|도 1칸, 개 2칸, 걸 3칸, 윷 4칸, 모 5칸이에요.
li|2|모나리자를 그린 사람은?|레오나르도 다빈치|고흐/피카소/모네|파리 루브르 박물관에 있어요.
li|2|별이 빛나는 밤을 그린 화가는?|고흐|모네/다빈치/뭉크|창밖 풍경과 기억을 섞어 그렸어요.
li|1|삼각형 세 각을 더하면 몇 도일까?|180도|90도/270도/360도|어떤 모양의 삼각형이든 똑같아요.
li|1|하루는 모두 몇 분일까?|1,440분|1,000분/2,400분/3,600분|24시간에 60분을 곱해요.
li|2|윤년에는 며칠이 있을까?|366일|364일/365일/367일|네 해에 한 번쯤 2월이 29일이 돼요.
li|1|'가는 말이 고와야' 다음에 오는 말은?|오는 말이 곱다|발 없는 말이 간다/천 리를 간다/말이 많다|내가 먼저 곱게 말해야 한다는 뜻이에요.
li|1|'백지장도' 다음에 오는 말은?|맞들면 낫다|종이다/찢어진다/가볍다|쉬운 일도 함께 하면 더 쉽다는 뜻이에요.
li|2|'설상가상'의 뜻은?|나쁜 일이 겹침|눈이 많이 옴/좋은 일이 겹침/아주 추움|눈 위에 서리가 덮인다는 말이에요.
li|2|김치가 익을 때 새콤해지는 까닭은?|유산균이 늘어나서|소금이 녹아서/고추가 매워서/물이 생겨서|요구르트에도 유산균이 들어 있어요.
li|3|심폐소생술에서 가슴은 1분에 몇 번쯤 누를까?|100~120번|30~40번/60~70번/200번 이상|5cm쯤 깊이로 빠르고 세게 눌러요. 먼저 119에 전화해요.
li|3|비행기 블랙박스는 무슨 색일까?|주황색|검은색/은색/노란색|사고가 났을 때 눈에 잘 띄어야 해서예요.
li|2|커피콩은 사실 무엇일까?|열매 속 씨앗|뿌리/콩 종류/나무껍질|빨간 열매 안에 두 알씩 들어 있어요.`;
const Q=RAW.split('\n').map((l,i)=>{const[c,lv,q,a,w,x]=l.split('|');return{id:c+i,c,lv:+lv,q,a,w:w.split('/'),x,k:q.slice(0,24)}});
const S=(()=>{let o={};const L=()=>{try{o=JSON.parse(localStorage.getItem('ft3dPlay')||'{}')}catch(e){}};L();return{get:(k,d)=>{L();return o[k]===undefined?d:o[k]},set:(k,v)=>{L();o[k]=v;try{localStorage.setItem('ft3dPlay',JSON.stringify(o))}catch(e){}}}})();
const FAM=['아빠','엄마','하준','이준'],shuf=(a,r=Math.random)=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a},day=()=>{const d=new Date();return d.getFullYear()*1e4+(d.getMonth()+1)*100+d.getDate()},esc=s=>String(s).replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const who=()=>S.get('player',FAM[2]),mine=()=>{const t=S.get('triv',{});return t[who()]||{n:0,ok:0,miss:[],seen:[],day:0,st:0}},save=m=>{const t=S.get('triv',{});t[who()]=m;S.set('triv',t)};
const today=()=>{let s=day()*7919%2147483647;const r=()=>(s=s*16807%2147483647)/2147483647;const A=shuf(Q.filter(q=>q.lv===1),r)[0],B=shuf(Q.filter(q=>q.lv===2&&q.c!==A.c),r)[0],C=shuf(Q.filter(q=>q.lv===3&&q.c!==A.c&&q.c!==B.c),r)[0];return[A,B,C]};
const CSS=`#jjtv{position:fixed;inset:0;z-index:95;background:rgba(12,26,34,.55);display:flex;align-items:flex-end;justify-content:center;font-family:'Gothic A1','Noto Sans KR',sans-serif;color:#182329;word-break:keep-all;-webkit-text-size-adjust:100%}#jjtv *{box-sizing:border-box}#jjtv .b{background:#fffdf7;width:min(620px,100vw);max-height:94dvh;overflow:auto;border-radius:24px 24px 0 0;padding:16px 16px calc(18px + env(safe-area-inset-bottom));overscroll-behavior:contain}@media(min-width:660px){#jjtv{align-items:center}#jjtv .b{border-radius:24px;padding:20px}}
#jjtv button{font-family:inherit;color:inherit;cursor:pointer;border:0;background:none;text-wrap:balance}#jjtv .h{display:flex;align-items:center;gap:10px;margin-bottom:12px}#jjtv .h b{font-size:21px;font-weight:900;white-space:nowrap}#jjtv .h small{font-size:14px;color:#4d5a62;white-space:nowrap}#jjtv .h .x{margin-left:auto;width:44px;height:44px;border-radius:14px;background:#efe9db;font-size:17px;flex:none}
#jjtv .p{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:12px}#jjtv .p button{height:44px;border-radius:14px;background:#efe9db;font-size:16px;font-weight:700}#jjtv .p .on{background:#1f7a6b;color:#fff}
#jjtv .d{display:flex;width:100%;align-items:center;gap:12px;text-align:left;background:linear-gradient(100deg,#ff7a1a,#f4a400);color:#fff;border-radius:20px;padding:16px;margin-bottom:10px}#jjtv .d i{font-style:normal;font-size:38px;line-height:1}#jjtv .d b{display:block;font-size:19px;font-weight:900}#jjtv .d span{font-size:14.5px}
#jjtv .g{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}#jjtv .g button{display:flex;align-items:center;gap:10px;text-align:left;background:#fff;border:1.5px solid #e6dcc6;border-radius:18px;padding:12px;min-height:66px}#jjtv .g i{font-style:normal;font-size:28px;line-height:1}#jjtv .g b{display:block;font-size:16.5px;font-weight:800;white-space:nowrap}#jjtv .g small{font-size:13px;color:#4d5a62;white-space:nowrap}#jjtv .g .w{grid-column:1/-1;background:#e8f4f1;border-color:#b9ddd4}
#jjtv .pg{height:9px;border-radius:5px;background:#ece4d2;overflow:hidden;margin:2px 0 14px}#jjtv .pg i{display:block;height:100%;background:#1f7a6b;transition:width .3s}#jjtv .c{display:inline-block;background:#e8f4f1;color:#17594e;border-radius:10px;padding:5px 10px;font-size:14px;font-weight:700;margin-bottom:8px}#jjtv .q{font-size:23px;line-height:1.42;font-weight:900;margin:0 0 14px;text-wrap:balance}
#jjtv .a{display:grid;gap:8px}#jjtv .a button{min-height:56px;border-radius:17px;background:#fff;border:2px solid #e2d8c2;font-size:18px;font-weight:700;padding:10px 14px;text-align:left}#jjtv .a .ok{background:#1f7a6b;border-color:#1f7a6b;color:#fff}#jjtv .a .ng{background:#fbe3df;border-color:#d9523d;color:#8c2415}#jjtv .a button:disabled{opacity:1}#jjtv .a .dim{opacity:.45!important}
#jjtv .e{margin-top:12px;background:#fff4d6;border-radius:18px;padding:13px 15px;font-size:16.5px;line-height:1.55}#jjtv .e b{display:block;font-size:18px;margin-bottom:3px}#jjtv .nx{width:100%;height:56px;border-radius:18px;background:#ff7a1a;color:#fff;font-size:18px;font-weight:900;margin-top:12px}#jjtv .r{display:flex;gap:8px}#jjtv .r .nx.s{background:#efe9db;color:#182329}
#jjtv .z{text-align:center;padding:10px 0 4px}#jjtv .z i{font-style:normal;font-size:64px;line-height:1.1}#jjtv .z b{display:block;font-size:30px;font-weight:900;margin:4px 0}#jjtv .z p{margin:0;font-size:16px;color:#3c4a52}#jjtv .m{margin-top:14px;border-top:1.5px solid #ece4d2;padding-top:10px;font-size:15.5px;line-height:1.5}#jjtv .m div{padding:6px 0}#jjtv .m u{text-decoration:none;color:#17594e;font-weight:800}#jjtv .t{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:12px;text-align:center;font-size:14px;color:#3c4a52}#jjtv .t b{display:block;font-size:20px;color:#182329}`;
let ac=null;const beep=(f,d,t=0)=>{try{const A=window.AudioContext||window.webkitAudioContext;ac=ac||new A();const o=ac.createOscillator(),g=ac.createGain(),s=ac.currentTime+t;o.type='triangle';o.frequency.value=f;g.gain.setValueAtTime(.0001,s);g.gain.exponentialRampToValueAtTime(.12,s+.02);g.gain.exponentialRampToValueAtTime(.0001,s+d);o.connect(g).connect(ac.destination);o.start(s);o.stop(s+d)}catch(e){}};
const box=()=>{let e=document.getElementById('jjtv');if(!e){if(!document.getElementById('jjtvc')){const s=document.createElement('style');s.id='jjtvc';s.textContent=CSS;document.head.appendChild(s)}e=document.createElement('div');e.id='jjtv';e.setAttribute('role','dialog');e.setAttribute('aria-label','상식 퀴즈');e.innerHTML='<div class="b"></div>';document.body.appendChild(e);e.addEventListener('click',v=>{if(v.target===e&&!RUN)close()});for(const t of['pointerdown','wheel','touchstart','touchmove','keydown'])e.addEventListener(t,v=>v.stopPropagation(),{passive:true})}return e.firstElementChild};
let RUN=null;const close=()=>{RUN=null;const e=document.getElementById('jjtv');if(e)e.remove();window.dispatchEvent(new Event('jjtrivia'))};
function menu(){RUN=null;const b=box(),m=mine(),done=m.day===day();b.innerHTML=`<div class="h"><b>🧠 상식 퀴즈</b><small>${Q.length}문제</small><button class="x" aria-label="닫기">✕</button></div><div class="p">${FAM.map(f=>`<button data-p="${f}" class="${f===who()?'on':''}">${f}</button>`).join('')}</div>
<button class="d" data-d="1"><i>${done?'✅':'📅'}</i><div><b>오늘의 문제 3개</b><span>${done?`오늘은 풀었어요 · ${m.st}일 연속`:'온 가족이 같은 문제를 풀어요'}</span></div></button>
<div class="g"><button class="w" data-c="all"><i>🎲</i><div><b>골고루 10문제</b><small>모든 분야에서 섞어서</small></div></button>${Object.entries(CAT).map(([k,[i,n]])=>`<button data-c="${k}"><i>${i}</i><div><b>${n}</b><small>${Q.filter(q=>q.c===k).length}문제</small></div></button>`).join('')}<button data-c="miss" ${m.miss.length?'':'disabled style="opacity:.5"'}><i>🔁</i><div><b>틀린 문제</b><small>${m.miss.length}개</small></div></button></div>
<div class="t">${FAM.map(f=>{const o=(S.get('triv',{}))[f];return`<div>${f}<b>${o?o.ok:0}</b>맞힘</div>`}).join('')}</div>`;
b.querySelector('.x').onclick=close;b.querySelectorAll('[data-p]').forEach(e=>e.onclick=()=>{S.set('player',e.dataset.p);menu()});b.querySelector('[data-d]').onclick=()=>start('day');b.querySelectorAll('[data-c]').forEach(e=>e.onclick=()=>start(e.dataset.c))}
function start(c){const m=mine();let L;if(c==='day')L=today();else if(c==='miss')L=shuf(Q.filter(q=>m.miss.includes(q.k))).slice(0,10);else{const P=Q.filter(q=>c==='all'||q.c===c),sn=new Set(m.seen);let A=shuf(P.filter(q=>!sn.has(q.k)));if(A.length<10){m.seen=m.seen.filter(k=>!P.some(q=>q.k===k));save(m);A=A.concat(shuf(P.filter(q=>!A.includes(q))))}L=A.slice(0,10).sort((a,b)=>a.lv-b.lv)}if(!L.length)return menu();RUN={c,L,i:0,ok:0,bad:[]};show()}
function show(){const b=box(),R=RUN,q=R.L[R.i];if(!q)return end();const ch=shuf([q.a,...q.w]);b.innerHTML=`<div class="h"><b>${R.i+1} / ${R.L.length}</b><small>${esc(who())} · ${R.ok}개 맞힘</small><button class="x" aria-label="그만">✕</button></div><div class="pg"><i style="width:${R.i/R.L.length*100}%"></i></div><span class="c">${CAT[q.c][0]} ${CAT[q.c][1]} · ${['','쉬움','보통','어려움'][q.lv]}</span><p class="q">${esc(q.q)}</p><div class="a">${ch.map(c=>`<button>${esc(c)}</button>`).join('')}</div>`;b.scrollTop=0;b.querySelector('.x').onclick=()=>menu();const B=[...b.querySelectorAll('.a button')];B.forEach((e,i)=>e.onclick=()=>{const ok=ch[i]===q.a,m=mine();B.forEach((z,k)=>{z.disabled=true;z.classList.add(ch[k]===q.a?'ok':z===e?'ng':'dim')});m.n++;m.seen=[...m.seen.filter(k=>k!==q.k),q.k].slice(-400);if(ok){m.ok++;R.ok++;m.miss=m.miss.filter(k=>k!==q.k);beep(660,.14);beep(990,.2,.1)}else{R.bad.push(q);if(!m.miss.includes(q.k))m.miss.push(q.k);beep(200,.25)}save(m);const x=document.createElement('div');x.innerHTML=`<div class="e"><b>${ok?'⭕ 맞았어요':'정답은 '+esc(q.a)}</b>${esc(q.x)}</div><button class="nx">${R.i+1<R.L.length?'다음 문제':'결과 보기'}</button>`;b.appendChild(x);x.querySelector('.nx').onclick=()=>{R.i++;show()};x.scrollIntoView({block:'end',behavior:'smooth'})})}
function end(){const b=box(),R=RUN,n=R.L.length,k=R.ok/n,m=mine();if(R.c==='day'&&m.day!==day()){const y=new Date();y.setDate(y.getDate()-1);const yd=y.getFullYear()*1e4+(y.getMonth()+1)*100+y.getDate();m.st=m.day===yd?m.st+1:1;m.day=day();save(m)}RUN=null;
b.innerHTML=`<div class="h"><b>결과</b><button class="x" aria-label="닫기">✕</button></div><div class="z"><i>${k===1?'🏆':k>=.7?'🥇':k>=.4?'🥈':'🥉'}</i><b>${R.ok} / ${n}</b><p>${esc(who())} · ${k===1?'모두 맞혔어요!':k>=.7?'아주 잘했어요':k>=.4?'잘했어요':'풀이를 읽고 한 번 더 해 봐요'}${R.c==='day'?` · ${m.st}일 연속`:''}</p></div>${R.bad.length?`<div class="m">${R.bad.map(q=>`<div>${esc(q.q)}<br><u>${esc(q.a)}</u></div>`).join('')}</div>`:''}<div class="r"><button class="nx s" data-m>처음으로</button><button class="nx" data-r>${R.c==='day'?'10문제 더':'한 번 더'}</button></div>`;b.querySelector('.x').onclick=close;b.querySelector('[data-m]').onclick=menu;b.querySelector('[data-r]').onclick=()=>start(R.c==='day'?'all':R.c==='miss'&&!mine().miss.length?'all':R.c)}
window.JJTrivia={open:o=>{o&&o.cat?start(o.cat):menu()},daily:()=>start('day'),state:()=>{const m=mine();return{who:who(),done:m.day===day(),st:m.st,ok:m.ok,total:Q.length}},_Q:Q}})();
