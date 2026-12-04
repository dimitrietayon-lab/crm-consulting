-- „vernetzt"-Schritt: Ansprechpartner neu setzen sowie LinkedIn-Profil-Link und
-- E-Mail direkt im Schritt-Formular pflegen. Die Felder zeigen auf echte
-- AcquisitionTarget-Spalten (contactName, contactLinkedIn, contactEmail).

UPDATE "AcquisitionPipelineStep" SET
  "requiredFields" = $j$[
    {"payload":"contactName","label":"Ansprechpartner","type":"text","required":true},
    {"payload":"contactLinkedIn","label":"LinkedIn-Profil (Link)","type":"text"},
    {"payload":"contactEmail","label":"E-Mail","type":"text"}
  ]$j$
WHERE "status" = 'vernetzt';
