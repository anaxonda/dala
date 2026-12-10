const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const directory = process.argv[2];
const source = fs.readFileSync(`${directory}/background.js`, 'utf8');
const helper = source.slice(source.indexOf('const GENERIC_LINK_TITLE'), source.indexOf('async function handleContextMenuClick('));
const headline = { textContent: '  Show HN: A real   title ' };
const row = { querySelector: selector => selector.includes('.titleline') ? headline : null };
const context = vm.createContext({
    URL, console,
    location: { href: 'https://news.ycombinator.com/news' },
    document: {
        getElementById: id => (id === '50840177' ? row : null),
        querySelectorAll: () => []
    }
});
vm.runInContext(helper, context);
assert.equal(context.findListedLinkTitle('https://news.ycombinator.com/item?id=50840177'), 'Show HN: A real title');
assert.equal(context.findListedLinkTitle('https://news.ycombinator.com/item?id=1'), '');
for (const text of ['33 comments', '290 comments', '1 comment', 'discuss', '1.2k comments']) {
    assert.ok(vm.runInContext(`GENERIC_LINK_TITLE.test(${JSON.stringify(text)})`, context), text);
}
assert.ok(!vm.runInContext('GENERIC_LINK_TITLE.test("Comments on the 2026 budget")', context));
