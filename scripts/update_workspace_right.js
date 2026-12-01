const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'dictionary_v11.html'), 'utf8');
if (!source.includes('</body>')) throw new Error('Cannot locate the v11 body ending');
const companion = source.replace('</body>', '<script src="workspace_bridge.js?v=12"></script>\n<script src="workspace_right_enhancements.js?v=12"></script>\n</body>');
fs.writeFileSync(path.join(root, 'dictionary_workspace_right.html'), companion);
console.log('Updated dictionary_workspace_right.html from dictionary_v11.html');
