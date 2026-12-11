import json, os, subprocess, sys

product_id, price, size, folder = sys.argv[1:5]
whop = os.path.expanduser(r"~\.local\bin\whop.exe")
cmd = [whop, "variants", "create", "--account_id", "biz_jOMZezlkGHHFwv",
       "--product_id", product_id, "--billing_type", "one_time",
       "--release_method", "buy_now", "--visibility", "visible", "--currency", "usd",
       "--initial_price", price, "--stock", "1", "--unlimited_stock=false",
       "--attributes", json.dumps({"size": size}), "--title", f"Size {size}",
       "--metadata", json.dumps({"options": size}),
       "--idempotency-key", f"frames{folder}-variant-v1", "--format", "json"]
r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
print(r.stdout)
if r.stderr.strip():
    print(r.stderr, file=sys.stderr)
if r.returncode != 0:
    print(f"VARIANT_CREATE_FAILED exit={r.returncode}")
    sys.exit(r.returncode)
base = r"C:\Users\user\Documents\hhh sports\products"
open(os.path.join(base, f"{folder}-variant.json"), "w", encoding="utf-8").write(r.stdout)
obj = json.loads(r.stdout)
print(f"VARIANT_ID={obj.get('id')} stock={obj.get('stock')} unlimited={obj.get('unlimited_stock')} price={obj.get('initial_price')}")
