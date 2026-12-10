{
	"translatorID": "779b61b1-37fa-45f7-9770-8804a042f75d",
	"label": "RISS",
	"creator": "Abe Jellinek",
	"target": "^https?://www\\.riss\\.kr/",
	"minVersion": "5.0",
	"maxVersion": "",
	"priority": 100,
	"inRepository": true,
	"translatorType": 4,
	"browserSupport": "gcsibv",
	"lastUpdated": "2026-12-10 17:13:27"
}

/*
	***** BEGIN LICENSE BLOCK *****

	Copyright © 2026 Abe Jellinek

	This file is part of Zotero.

	Zotero is free software: you can redistribute it and/or modify
	it under the terms of the GNU Affero General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Zotero is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
	GNU Affero General Public License for more details.

	You should have received a copy of the GNU Affero General Public License
	along with Zotero. If not, see <http://www.gnu.org/licenses/>.

	***** END LICENSE BLOCK *****
*/

const MAT_TYPES = {
	be54d9b8bc7cdb09: 'thesis',
	'1a0202e37d52c72d': 'journalArticle', // Korean journal article
	e21c2016a7c3498b: 'journalArticle', // Foreign journal article
	d7345961987b50bf: 'book'
};

function detectWeb(doc, url) {
	if (url.includes('/DetailView.do')) {
		let matType = new URL(url).searchParams.get('p_mat_type');
		if (MAT_TYPES[matType] && doc.querySelector('[onclick*="exportContent.open"]')) {
			return MAT_TYPES[matType];
		}
	}
	else if (getSearchResults(doc, true)) {
		return 'multiple';
	}
	return false;
}

function getSearchResults(doc, checkOnly) {
	var items = {};
	var found = false;
	var rows = doc.querySelectorAll('.srchResultListW p.title > a[href*="/DetailView.do"]');
	for (let row of rows) {
		let href = row.href;
		let matType = new URL(href).searchParams.get('p_mat_type');
		let title = ZU.trimInternal(row.textContent);
		if (!href || !title || !MAT_TYPES[matType]) continue;
		if (checkOnly) return true;
		found = true;
		items[href] = title;
	}
	return found ? items : false;
}

async function doWeb(doc, url) {
	if (detectWeb(doc, url) == 'multiple') {
		let items = await Zotero.selectItems(getSearchResults(doc, false));
		if (!items) return;
		for (let url of Object.keys(items)) {
			await scrape(url);
		}
	}
	else {
		await scrape(url);
	}
}

async function scrape(url) {
	let params = new URL(url).searchParams;
	let matType = params.get('p_mat_type');
	let controlNo = params.get('control_no');
	// Same request as the "EndNote / Mendeley" option in the Export dialog,
	// with all fields selected (a POST is rejected from the Connector)
	let ris = await requestText(`/ExportApply.do?p_mat_type=${matType}&control_no=${controlNo}&format=endNote`
		+ '&t1=on&a1=on&jo=on&vl=on&pb=on&m1=on&pg=on&y1=on&cy=on&kw=on&sn=on&n2=on&n1=on');

	let translator = Zotero.loadTranslator('import');
	translator.setTranslator('32d59d2d-b65a-4da4-b0a3-bdd3cfb979e7'); // RIS
	// Multi-line fields (table of contents, abstract) contain bare CRs,
	// and multiple ISBNs are separated by <br>
	ris = ris.replace(/\r\n/g, '\n').replace(/\r/g, ' ').replace(/<br>/g, ' ');
	// ST is the subtitle, not a short title
	let subtitle = ris.match(/^ST {2}- (.+)$/m);
	ris = ris.replace(/^ST {2}- .*\n/m, '');
	translator.setString(ris);
	translator.setHandler('itemDone', (_obj, item) => {
		if (item.DOI) {
			item.DOI = ZU.cleanDOI(item.DOI);
		}
		if (item.itemType == 'thesis' && item.extra && !item.thesisType) {
			// M1 holds the degree type, e.g. 국내석사학위논문
			item.thesisType = item.extra;
			delete item.extra;
		}
		if (subtitle) {
			item.title += ': ' + subtitle[1].trim();
			delete item.shortTitle;
		}
		if (item.ISSN) {
			item.ISSN = item.ISSN.split(/[;\s]+/).join(', ');
		}
		if (item.language == '-') {
			delete item.language;
		}
		if (item.abstractNote) {
			item.abstractNote = ZU.trimInternal(item.abstractNote);
		}
		if (item.journalAbbreviation == item.publicationTitle) {
			delete item.journalAbbreviation;
		}
		// N1 is the table of contents
		item.notes = [];
		item.complete();
	});
	await translator.translate();
}

/** BEGIN TEST CASES **/
var testCases = [
	{
		"type": "web",
		"url": "https://www.riss.kr/search/detail/DetailView.do?p_mat_type=be54d9b8bc7cdb09&control_no=353265cf04d34a8cffe0bdc3ef48d419",
		"items": [
			{
				"itemType": "thesis",
				"title": "교권침해를 경험한 초등학교 교사의 스트레스가 우울에 미치는 영향에서 자기효능감의 매개효과",
				"creators": [
					{
						"lastName": "박기남",
						"creatorType": "author",
						"fieldMode": 1
					}
				],
				"date": "2024",
				"abstractNote": "교권침해를 경험한 초등학교 교사의 스트레스가 우울에 미치는 영향에서 자기효능감의 매개효과 박기남 상담심리학과 호남신학대학교 상담대학원 본 연구의 목적은 교권침해를 경험한 초등학교 교사의 스트레스가 우울에 미치는 관계에 대해서 알아보고, 스트레스가 우울의 관계에 있어서 자기효능감의 매개효과를 확인하는데 있다. 연구목적을 이루기 위한 연구문제는 첫째, 교권침해를 경험한 초등학교 교사의 스트레스, 우울, 자기효능감 사이에는 어떤 관계가 있는가? 둘째, 교권침해를 경험한 초등학교 교사의 스트레스가 우울에 미치는 영향에 있어서 자기효능감은 매개효과가 있는가? 로 선정하였다. 이를 검증하기 위하여 전국에 소재한 초등학교 교사 200명을 대상으로 자기보고식 설문지를 통해 교권침해 경험으로 인한 스트레스, 우울, 자기효능감의 정도를 측정하였으며, 이 중 교권침해를 경험한 교사 168명을 대상으로 분석을 진행하였다. 연구 결과를 요약하면 다음과 같다. 교사들 중 73.82%가 여성이었으며, 30-39세 연령대에서 가장 많은 참여가 이루어졌다. 교육 경력은 10년 이상에서 20년 미만인 교사들이 가장 많았고, 학교 규모는 36개 이상의 학급을 가진 교사들이 가장 많았다. 학급 당 학생 수는 주로 21명 이상이었고, 대부분이 담임 교사의 역할을 수행하고 있었다. 또한 대부분의 학교가 도시에 위치하였고, 학사 학위를 보유한 교사들이 많았다. 결혼 여부에서는 기혼 교사가 미혼 교사보다 많았으며, 기독교가 가장 많은 종교로 나타났다. 심리 상담 경험은 31.5%의 교사가 경험이 있었다. 교사들이 주로 스트레스를 받는 원인은 학부모에서 나타났으며, 스트레스 해소 방법 중 가장 흔한 것은 취미 활동이었다. 교사들은 스트레스를 긍정적으로 인식하기보다는 부정적으로 인식하는 경향이 있었으며, 자아효능감은 평균 대비 자신감과 과제 난이도에서 낮은 결과를 보였지만, 자기조절효능감은 평균보다 높아 전체 자아효능감 점수에서 자기조절효능감의 비중이 높았다. 우울에 대한 평균 점수는 41.9점으로 나타났다. 나이에 따른 스트레스 차이를 조사한 결과, 20-29세 그룹과 30-39세 그룹은 50세 이상 그룹보다 높은 스트레스를 경험하였다. 교육 경력에 따른 스트레스 차이에서는 10년 미만 교육 경력 그룹이 20년 이상 교육 경력 그룹보다 높은 스트레스를 보였다. 직위에 따른 스트레스 차이에서는 담임 교사 그룹이 관리자(교장, 교감) 그룹보다 높은 스트레스를 경험했다. 결혼 여부에 따라서는 미혼 교사들이 기혼 교사들보다 높은 스트레스 수준을 보였다. 심리 상담 경험에 따른 스트레스 차이에서는 6회 이상 심리 상담을 받은 그룹이 심리 상담 경험이 없거나 1회로 응답한 그룹보다 높은 스트레스를 경험했다. 또한 6회 이상이 1회로 응답한 그룹보다 높은 스트레스를 보였다. 그리고 교육권을 침해받은 초등학교 교사들의 스트레스가 우울에 미치는 영향에서 전체 자기효능감이 일부 매개 역할을 하는 것으로 확인되었다. 또한 자기효능감의 하위요인 중 하나인 자신감은 교육권을 침해받은 초등학교 교사들의 스트레스가 우울에 미치는 영향에서 일부 매개 역할을 하는 것으로 나타났다. 자기효능감의 다른 하위요인인 자기조절 효능감과 과제 난이도 선호도 역시 교육권을 침해받은 초등학교 교사들의 스트레스와 우울 간의 영향에서 일부 매개 역할을 하는 것으로 확인된다. 이러한 결과를 근거로 제언하자면 다음과 같다. 먼저 실천적 제언으로는 첫째, 교사의 교권 보호 및 강화를 위해 정책을 개정 및 수립해야 한다. 둘째, 교사 복지 및 지원 체계를 강화하는 것이 필요하다. 셋째, 정기적인 심리 상태 평가 및 모니터링을 시행해야 한다. 넷째, 교육 커뮤니티 및 네트워크 지원을 해야 한다. 다섯째, 멘토링 및 동료 지원 프로그램을 마련한다. 여섯째, 정서적 지원을 위한 정기적인 모임 및 워크숍이 필요하다. 정책적 제언으로는, 첫째, 교권 보호 및 강화를 위한 정책 개정과 수립이 필요하다. 둘째, 교사 복지 및 지원 체계 강화가 필요하다. 셋째, 정기적인 심리 상태 평가 및 모니터링을 실시해야 한다. 넷째, 교육 커뮤니티 및 네트워크 지원이 필요하다. 다섯째, 직무 스트레스 관리를 위한 정책 개발이 필요하다. 여섯째, 교육정책 결정 과정에서 교사의 참여 증진해야 한다. 일곱째, 교사 전문성 강화 및 연수 프로그램을 개발해야 한다. 여덟째, 학생과 학부모의 인식 개선을 위한 연수 프로그램 개발이 필요하다. 아홉째, 학교 환경 개선 및 안전한 교육 환경 조성을 위한 정책 마련이 필요하다. 이러한 연구 제언들은 현 연구의 결과를 바탕으로 학교 환경과 교사의 복지에 대한 더 깊은 이해를 촉진하고, 관련 분야의 연구 및 정책 개발에 기여할 수 있을 것이다. 주제어: 초등학교 교사, 교권침해, 스트레스, 우울, 자기효능감",
				"libraryCatalog": "RISS",
				"place": "광주",
				"thesisType": "국내석사학위논문",
				"university": "호남신학대학교 상담대학원",
				"url": "https://www.riss.kr/link?id=T16936872",
				"attachments": [],
				"tags": [
					{
						"tag": "상담심리"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.riss.kr/search/detail/DetailView.do?p_mat_type=1a0202e37d52c72d&control_no=9b534da264094cb0c85d2949c297615a",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "교권침해 실태와 영향요인에 대한 연구: 학부모의 인식을 중심으로",
				"creators": [
					{
						"lastName": "최선옥",
						"creatorType": "author",
						"fieldMode": 1
					},
					{
						"lastName": "염보아",
						"creatorType": "author",
						"fieldMode": 1
					},
					{
						"lastName": "황의갑",
						"creatorType": "author",
						"fieldMode": 1
					}
				],
				"date": "2018",
				"DOI": "10.25023/kapsa.14.4.2018.02.165",
				"abstractNote": "This study attempted an exploratory study on violence against teachers. Violence against teachers have continued to increase in our society. Adding on previous research on violence against teachers by students, this study gave attention to the role and the perception of parents. Out of 449 press releases during the last three years with the key words \"violence against teacher,\" 269 articles were collected and used to estimate the prevalence of violence against teachers. The results showed an interesting pattern that more violence against teachers were committed by parents than by students. As well, the analyses of online survey of 424 parents from elementary, middle, and high schools showed that those parents who had higher perceptions of general violence against teachers in our society and schools were likely to had higher perceptions of provability of violence against teachers in the school where their children was associated. On the other hand, those parents who showed a higher evaluation of their schools expressed lower provability of violence against teachers. Suggestions for the policy and future research were discussed based on the findings. 이 연구는 교권침해가 계속 증가하고 있는 가운데 교권침해와 관련된 언론보도자료 분석과 이에 따른 학부모의 교권침해에 대한 인식, 그리고 교권침해 가능 상황에 대한 학부모의 인식에 영향을 미치는 요인을 살펴보고자 한다. 이를 위하여 최근 3년간 주요언론과 방송사 그리고 경기지역 종합신문에 보도된 교권침해 기사를 검색하였고 총 449건 중 269건이 ‘교권침해’나 ‘교권침해 보호’와 관련되었다. 그리고 경기도내 초・중・고등학교 95개교 각 1학급의 학부모를 대상으로 온라인 설문조사를 실시하여 전체 424명 중 불성실한 응답 8명을 제외한 416명을 분석하였다. 연구결과, 2014년부터 언론보도 건수는 증가하고 있고, 2016년에 114건으로 전년대비 2배 가까이 증가하였으며, 2017년에도 6월까지 49건이 보도되어 우리사회의 교권침해에 대한 관심이 증가하고 있음을 알 수 있었다. 설문분석 결과에서도 학부모들 대다수가 우리사회의 교권침해가 ‘심각하다’고 인식한 반면에 자녀가 재학 중인 학교의 교권침해는 ‘심각하지 않다’고 인식하는 흥미로운 경향을 보였다. 학부모의 교권침해 인식에 영향을 미치는 요인으로는 ’학생인권침해에 따른 교권침해 가능 상황‘이 유의미하게 나타났고, 학생의 교권침해 가능상황에 대한 학부모의 인식에 영향을 미치는 요인은 학부모의 우리사회와 자녀 학교의 교권침해에 대한 종합적인 인식과 학교에 대한 전반적인 평가가 중요하게 나타났다. 이러한 연구결과에 근거하여 교권침해에 대한 학부모의 인식의 변화를 위한 정책대안에 대하여 논하였다.",
				"issue": "4",
				"language": "Korean",
				"libraryCatalog": "RISS",
				"pages": "165-190",
				"publicationTitle": "한국치안행정논집",
				"shortTitle": "교권침해 실태와 영향요인에 대한 연구",
				"url": "https://www.riss.kr/link?id=A105122194",
				"volume": "14",
				"attachments": [],
				"tags": [
					{
						"tag": "Evaluation of School"
					},
					{
						"tag": "Perception of Parents"
					},
					{
						"tag": "Students’ Rights"
					},
					{
						"tag": "Teacher‘s Rights"
					},
					{
						"tag": "Violence against Teachers"
					},
					{
						"tag": "교권"
					},
					{
						"tag": "교권침해"
					},
					{
						"tag": "학교평가별사법경찰"
					},
					{
						"tag": "학부모 인식"
					},
					{
						"tag": "학생인권"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.riss.kr/search/detail/DetailView.do?p_mat_type=e21c2016a7c3498b&control_no=5152058317f5bf96",
		"items": [
			{
				"itemType": "journalArticle",
				"title": "Teacher Stress: An Eight-Year Follow-Up Study on Teacher's Work, Stress, and Health",
				"creators": [
					{
						"lastName": "Kinnunen",
						"firstName": "U.",
						"creatorType": "author"
					},
					{
						"lastName": "Salo",
						"firstName": "K.",
						"creatorType": "author"
					}
				],
				"date": "1994",
				"ISSN": "1061-5806, 1477-2205",
				"issue": "4",
				"libraryCatalog": "RISS",
				"pages": "319",
				"publicationTitle": "ANXIETY STRESS AND COPING",
				"shortTitle": "Teacher Stress",
				"url": "https://www.riss.kr/link?id=O6012422",
				"volume": "7",
				"attachments": [],
				"tags": [],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.riss.kr/search/detail/DetailView.do?p_mat_type=d7345961987b50bf&control_no=4fa9c4d99d67eda2ffe0bdc3ef48d419",
		"items": [
			{
				"itemType": "book",
				"title": "Addressing stress with self-compassion: a guide for early childhood teachers",
				"creators": [
					{
						"lastName": "Barry",
						"firstName": "David P",
						"creatorType": "author"
					},
					{
						"lastName": "Neff",
						"firstName": "Kristin",
						"creatorType": "author"
					}
				],
				"date": "2024",
				"ISBN": "9780807769850 9780807769843 9780807782460",
				"libraryCatalog": "RISS",
				"shortTitle": "Addressing stress with self-compassion",
				"url": "https://www.riss.kr/link?id=M17455780",
				"attachments": [],
				"tags": [
					{
						"tag": "Anxiety"
					},
					{
						"tag": "Early childhood educators"
					},
					{
						"tag": "Early childhood teachers"
					},
					{
						"tag": "Stress management"
					},
					{
						"tag": "Teaching"
					},
					{
						"tag": "스트레스관리[스트레스管理]"
					},
					{
						"tag": "유치원교사[幼稚園敎師]"
					}
				],
				"notes": [],
				"seeAlso": []
			}
		]
	},
	{
		"type": "web",
		"url": "https://www.riss.kr/search/Search.do?isDetailSearch=N&searchGubun=true&viewYn=OP&query=%EA%B5%90%EA%B6%8C%20%EC%B9%A8%ED%95%B4&queryText=&iStartCount=0&iGroupView=5&icate=all&colName=bib_t",
		"items": "multiple"
	}
]
/** END TEST CASES **/
