<?php
// 全ページ共通の HTML。各ページで $page・$title・$description を決めてから読み込む。
// 中身の表示と計算は assets/app.js が行う。
if (!isset($page, $title, $description)) {
    http_response_code(404);
    exit;
}
header('Content-Type: text/html; charset=UTF-8');
$h = function ($text) {
    return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
};
?>
<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?= $h($title) ?> | MW4 武器分析</title>
  <meta name="description" content="<?= $h($description) ?>">
  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="assets/style.css">
  <script type="module" src="assets/app.js"></script>
</head>
<body data-page="<?= $h($page) ?>">
  <noscript>このサイトを使うには、ブラウザの JavaScript を有効にしてください。</noscript>
</body>
</html>
