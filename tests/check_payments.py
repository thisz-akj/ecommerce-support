import os,sys,tempfile,asyncio,hashlib,hmac,json,uuid
from unittest.mock import patch
from pathlib import Path
import httpx
test_directory = tempfile.TemporaryDirectory()
os.environ['STORE_DB_PATH']=str(Path(test_directory.name) / 'store.sqlite3')
os.environ['RAZORPAY_KEY_ID']='rzp_test_testing'
os.environ['RAZORPAY_KEY_SECRET']='test-secret'
os.environ['RAZORPAY_WEBHOOK_SECRET']='webhook-secret'
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.main import app
from backend.database import connect
from backend import payments
created={};payments_by_id={}
def gateway(path,payload=None):
 if path=='orders':
  key='order_Test'+str(len(created)+1);created[key]={'id':key,**payload};return created[key]
 if path.startswith('payments/'): return payments_by_id[path.split('/')[1]]
 if path.endswith('/payments'): return {'items':[v for v in payments_by_id.values() if v['order_id']==path.split('/')[1]]}
 raise AssertionError(path)
def capture(options,index=1):
 key='pay_Test'+str(index);payments_by_id[key]={'id':key,'order_id':options['order_id'],'amount':options['amount'],'currency':options['currency'],'status':'captured','captured':True,'amount_refunded':0}
 return {'razorpay_payment_id':key,'razorpay_signature':hmac.new(b'test-secret',f"{options['order_id']}|{key}".encode(),hashlib.sha256).hexdigest()}
async def main():
 with patch.object(payments,'gateway',gateway):
  async with app.router.lifespan_context(app):
   async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app),base_url='http://test') as c:
    token=(await c.post('/customer/register',json={'email':'payments@example.com','name':'Payment test','password':'long-test-password'})).json()['token']
    c.headers['Authorization']='Bearer '+token
    body={'request_id':str(uuid.uuid4()),'items':[{'variant_id':1,'quantity':2}]}
    assert (await c.post('/customer/orders',json=body)).status_code==405
    first=await c.post('/customer/payments/start',json=body);assert first.status_code==200,first.text
    result=first.json();order=result['order'];options=result['checkout']
    assert order['status']=='pending_payment' and options['amount']==699800
    retry=(await c.post('/customer/payments/start',json=body)).json();assert retry['checkout']==options and len(created)==1
    with connect() as db:
     row=db.execute('SELECT * FROM inventory WHERE variant_id=1').fetchone();assert row['on_hand']==18 and row['reserved']==2
    invalid={'order_id':order['id'],'razorpay_payment_id':'pay_Fake','razorpay_signature':'0'*64}
    assert (await c.post('/customer/payments/verify',json=invalid)).status_code==400
    verification={'order_id':order['id'],**capture(options)}
    payments_by_id['pay_Test1']['amount']=1
    assert (await c.post('/customer/payments/verify',json=verification)).status_code==409
    payments_by_id['pay_Test1']['amount']=options['amount']
    payments_by_id['pay_Test1']['status']='authorized';payments_by_id['pay_Test1']['captured']=False
    assert (await c.post('/customer/payments/verify',json=verification)).json()['status']=='pending_payment'
    payments_by_id['pay_Test1']['status']='captured';payments_by_id['pay_Test1']['captured']=True
    assert (await c.post('/customer/payments/verify',json=verification)).json()['status']=='paid'
    assert (await c.post('/customer/payments/verify',json=verification)).json()['status']=='paid'
    payload=json.dumps({'event':'payment.captured','payload':{'payment':{'entity':payments_by_id['pay_Test1']}}}).encode()
    sig=hmac.new(b'webhook-secret',payload,hashlib.sha256).hexdigest()
    assert (await c.post('/payments/webhook',content=payload,headers={'x-razorpay-signature':'wrong'})).status_code==400
    for _ in range(2): assert (await c.post('/payments/webhook',content=payload,headers={'x-razorpay-signature':sig})).status_code==200
    with connect() as db:
     row=db.execute('SELECT * FROM inventory WHERE variant_id=1').fetchone();assert row['on_hand']==16 and row['reserved']==0
     assert db.execute('SELECT COUNT(*) FROM inventory_history').fetchone()[0]==1
    other=(await c.post('/customer/register',json={'email':'other@example.com','name':'Other','password':'long-test-password'})).json()['token']
    assert (await c.post('/customer/payments/status',json={'order_id':order['id']},headers={'Authorization':'Bearer '+other})).status_code==404
    # Expiry releases stock. Late payment cannot consume stock already reserved elsewhere.
    next_body={'request_id':str(uuid.uuid4()),'items':[{'variant_id':7,'quantity':4}]}
    pending=(await c.post('/customer/payments/start',json=next_body)).json()
    with connect() as db: db.execute('UPDATE orders SET expires_at=0 WHERE id=?',(pending['order']['id'],))
    payments.expire_reservations()
    another=(await c.post('/customer/payments/start',json={**next_body,'request_id':str(uuid.uuid4())})).json()
    late={'order_id':pending['order']['id'],**capture(pending['checkout'],2)}
    assert (await c.post('/customer/payments/verify',json=late)).json()['status']=='paid_needs_review'
    cancelled=await c.post('/customer/payments/cancel',json={'order_id':another['order']['id']});assert cancelled.json()['status']=='cancelled',cancelled.text
    with connect() as db:
     row=db.execute('SELECT * FROM inventory WHERE variant_id=7').fetchone();assert row['on_hand']==4 and row['reserved']==0
 print('PASS: test-only checkout, server totals, reservation, retry, authorization, invalid signatures, wrong amounts, authorized vs captured, duplicate webhook, expiry, cancellation and late-capture stock safety')
if __name__ == '__main__':
 try:
  asyncio.run(main())
 finally:
  test_directory.cleanup()
