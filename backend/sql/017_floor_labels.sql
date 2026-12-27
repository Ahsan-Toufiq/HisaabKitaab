-- Normalize only unambiguous labels from the previous floor picker.
UPDATE hisaab_kitaab.units
 SET floor=substring(trim(floor) FROM '[0-9]+')
 WHERE trim(floor) ~* '^floor [1-9][0-9]{0,2}$';
UPDATE hisaab_kitaab.units u SET floor=f.label
 FROM (VALUES ('1st','First floor'),('2nd','Second floor'),('3rd','Third floor'),
 ('4th','Fourth floor'),('5th','Fifth floor'),('6th','Sixth floor'),('7th','Seventh floor'),
 ('8th','Eighth floor'),('9th','Ninth floor'),('10th','Tenth floor')) AS f(ordinal,label)
 WHERE lower(trim(u.floor)) IN (f.ordinal,f.ordinal||' floor',split_part(lower(f.label),' ',1));
