"""Assembles web/index.html from _base.css (mockup design), _extra.css, _body.html, _app.js."""
from pathlib import Path

W = Path(__file__).parent
html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Candor Narrative Pulse</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
{(W / '_base.css').read_text()}
{(W / '_extra.css').read_text()}
</style>
</head>
<body>
{(W / '_body.html').read_text()}
<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"></script>
<script>
{(W / '_app.js').read_text()}
</script>
</body>
</html>
"""
(W / "index.html").write_text(html)
print("web/index.html", len(html))
