-- All people, amounts and addresses are fictional. Anchor records to the same
-- Karachi billing calendar as the app, including the preceding calendar year.
DO $seed$
DECLARE
  org uuid := 'bcd70000-0000-4000-8000-000000000001';
  actor uuid := 'bcd70000-0000-4000-8000-000000000002';
  today date := (now() at time zone 'Asia/Karachi')::date;
  current_period date := date_trunc('month',today)::date;
  start_period date := (current_period - interval '15 months')::date;
  buildings text[] := ARRAY['Garden Court','Cedar Terraces','Market Arcade'];
  names text[] := ARRAY['Sara Mir','Hamza Karim','Iram Shah','','Daniyal Noor','Hina Abbas','Omar Zain','Maha Khan','Ali Zaman','Sana Raza','','Bilal Noor'];
  labels text[] := ARRAY['Shop G1','Flat 101','Flat 201','Flat 202'];
  floors text[] := ARRAY['Ground','First','Second','Second'];
  prop uuid; unit uuid; lease uuid; rule_id uuid; former uuid;
  rent bigint; receipt bigint; period date; receipt_date date; fee bigint;
BEGIN
  INSERT INTO hisaab_kitaab.organizations(id,name,slug) VALUES (org,'Garden Court Portfolio · Sample','sample');
  INSERT INTO hisaab_kitaab.users(id,org_id,name,login,role) VALUES (actor,org,'Sample Landlord','sample','admin');
  FOR p IN 1..3 LOOP
    INSERT INTO hisaab_kitaab.properties(org_id,name,address,due_day,payable_from)
      VALUES(org,buildings[p],(ARRAY['18 Garden Lane, Karachi','7 Cedar Road, Lahore','42 Market Street, Islamabad'])[p],10,'1') RETURNING id INTO prop;
    IF p<3 THEN
      INSERT INTO hisaab_kitaab.charge_rules(org_id,property_id,title,kind,amount,interval_months,start_month)
      VALUES(org,prop,CASE WHEN p=1 THEN 'Building maintenance' ELSE 'Common area cleaning' END,'fixed',360000,1,start_period) RETURNING id INTO rule_id;
    END IF;
    FOR i IN 1..4 LOOP
      rent := (22000+p*3500+i*1800)*100;
      INSERT INTO hisaab_kitaab.units(org_id,property_id,label,floor) VALUES(org,prop,CASE WHEN p=3 THEN 'Shop '||i ELSE labels[i] END,floors[i]) RETURNING id INTO unit;
      INSERT INTO hisaab_kitaab.unit_rent_terms VALUES(org,prop,unit,start_period,rent);
      IF p<3 THEN INSERT INTO hisaab_kitaab.rule_targets(org_id,property_id,rule_id,unit_id,weight) VALUES(org,prop,rule_id,unit,1); END IF;
      IF names[(p-1)*4+i]='' THEN
        IF p=1 THEN
          INSERT INTO hisaab_kitaab.leases(id,org_id,property_id,unit_id,resident,start_month,end_month,move_in,move_out)
          VALUES('bcd70000-0000-4000-8001-000000000004',org,prop,unit,'Faris Latif',start_period,start_period,start_period,(start_period+interval '1 month - 1 day')::date) RETURNING id INTO former;
          INSERT INTO hisaab_kitaab.rent_terms VALUES(org,former,start_period,rent);
          INSERT INTO hisaab_kitaab.movements(org_id,lease_id,month,kind,amount,note,received_on,method) VALUES(org,former,start_period,'payment',rent+90000,'',start_period+4,'Bank transfer');
        END IF;
        CONTINUE;
      END IF;
      lease := ('bcd70000-0000-4000-8001-' || lpad(((p-1)*4+i)::text,12,'0'))::uuid;
      INSERT INTO hisaab_kitaab.leases(id,org_id,property_id,unit_id,resident,start_month,move_in,deposit_agreed,opening_deposit_held)
        VALUES(lease,org,prop,unit,names[(p-1)*4+i],start_period,start_period,rent*2,0);
      INSERT INTO hisaab_kitaab.deposit_events(org_id,lease_id,occurred_on,kind,amount,note) VALUES(org,lease,start_period,'received',rent*2,'Move-in deposit');
      INSERT INTO hisaab_kitaab.rent_terms VALUES(org,lease,start_period,rent);
      FOR j IN 0..15 LOOP
        period := (start_period + make_interval(months=>j))::date;
        fee := CASE WHEN p=1 THEN 90000 WHEN p=2 THEN 90000 ELSE 0 END;
        receipt := rent+fee;
        IF j=12 AND i=1 THEN receipt:=receipt-320000; END IF;
        IF j=13 AND i=1 THEN receipt:=receipt+320000; END IF;
        IF j=15 THEN receipt:=CASE i WHEN 1 THEN receipt-750000 WHEN 2 THEN receipt+200000 WHEN 3 THEN 0 ELSE receipt END; END IF;
        receipt_date:=least(today,period+((j+i*2)%10));
        IF receipt>0 THEN INSERT INTO hisaab_kitaab.movements(org_id,lease_id,month,kind,amount,note,received_on,created_at,method)
          VALUES(org,lease,period,'payment',receipt,'',receipt_date,receipt_date,CASE WHEN i%2=0 THEN 'Cash' ELSE 'Bank transfer' END); END IF;
        IF j%4=1 AND i=1 THEN INSERT INTO hisaab_kitaab.expenses(org_id,lease_id,month,title,amount,credit) VALUES(org,lease,period,'Lock repair',85000,false); END IF;
      END LOOP;
    END LOOP;
    FOR j IN 0..6 LOOP
      period:=(current_period-make_interval(months=>j))::date;
      INSERT INTO hisaab_kitaab.owner_expenses(org_id,property_id,occurred_on,category,description,amount)
        VALUES(org,prop,least(today,period+3),'Maintenance',CASE WHEN j%2=0 THEN 'Common area servicing' ELSE 'Gate repair' END, (p*750+j*250+1100)*100);
    END LOOP;
  END LOOP;
END $seed$;
