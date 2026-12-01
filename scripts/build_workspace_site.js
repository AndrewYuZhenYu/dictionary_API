const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const output = path.join(root, 'site_workspace', 'dist');
fs.mkdirSync(path.join(output, 'vendor'), { recursive: true });
const files = [
    ['dictionary_workspace.html', 'index.html'],
    ['dictionary_workspace.html', 'dictionary_workspace.html'],
    ['dictionary_workspace_right.html', 'dictionary_workspace_right.html'],
    ['dictionary_v11.html', 'dictionary_v11.html'],
    ['dictionary_v10.5.html', 'dictionary_v10.5.html'],
    ['wordlist.js', 'wordlist.js'],
    ['workspace_bridge.js', 'workspace_bridge.js'],
    ['workspace_right_enhancements.js', 'workspace_right_enhancements.js'],
    ['workspace_sync_core.js', 'workspace_sync_core.js'],
    ['workspace_cloud.js', 'workspace_cloud.js'],
    ['assets/huanyu-wentong-mark-transparent.png', 'assets/huanyu-wentong-mark-transparent.png'],
    ['assets/huanyu-wentong-wordmark-transparent.png', 'assets/huanyu-wentong-wordmark-transparent.png'],
    ['assets/huanyu-wentong-favicon.png', 'assets/huanyu-wentong-favicon.png'],
    ['assets/huanyu-wentong-mark-160.webp', 'assets/huanyu-wentong-mark-160.webp'],
    ['assets/huanyu-wentong-wordmark-600.webp', 'assets/huanyu-wentong-wordmark-600.webp'],
    ['vendor/fflate.min.js', 'vendor/fflate.min.js']
];
for (const [source, target] of files) {
    fs.mkdirSync(path.dirname(path.join(output, target)), { recursive: true });
    fs.copyFileSync(path.join(root, source), path.join(output, target));
}
console.log(`Prepared ${files.length} static assets in ${output}`);
