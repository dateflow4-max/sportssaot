import re
html = open(r"C:\Users\user\Documents\hhh sports\products\dom.html", encoding="utf-8", errors="ignore").read()
print("len", len(html))
print("pieces", re.findall(r'data-piece="([^"]+)"', html))
print("data-frames", html.count("data-frames"))
print("new slug present", "racing-stripe-football-jersey" in html)
print("frame urls", len(re.findall(r"/frames/racing-stripe-football-jersey/frame_\d+\.webp", html)))
print("titles present", "Racing Stripe Football Jersey" in html)
