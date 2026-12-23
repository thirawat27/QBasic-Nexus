' Several statements on one line. Checked against QB64 2.1.
PRINT "a": PRINT "b"
FOR i = 1 TO 2: PRINT i: NEXT: PRINT "x"
IF i = 3 THEN PRINT "yes": PRINT "both" ELSE PRINT "no": PRINT "neither"
IF i = 4 THEN PRINT "yes": PRINT "both" ELSE PRINT "no": PRINT "neither"
n = 0: DO: n = n + 1: IF n = 3 THEN EXIT DO
LOOP: PRINT n
READ a, b$, c$: PRINT a; b$; "|"; c$
DATA -5, hello world , "quoted, comma"
limit = 3
FOR i = 1 TO limit: limit = 1: PRINT "loop": NEXT
i = 0: Greet: PRINT "end"
SUB Greet
    PRINT "hi"
END SUB

' EXPECT: a
' EXPECT: b
' EXPECT:  1
' EXPECT:  2
' EXPECT: x
' EXPECT: yes
' EXPECT: both
' EXPECT: no
' EXPECT: neither
' EXPECT:  3
' EXPECT: -5 hello world|quoted, comma
' EXPECT: loop
' EXPECT: loop
' EXPECT: loop
' EXPECT: hi
' EXPECT: end
