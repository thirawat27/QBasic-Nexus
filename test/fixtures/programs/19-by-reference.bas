' SUB and FUNCTION change the variables they are given. Checked against QB64 2.1.
TYPE Pair
    first AS INTEGER
    second AS LONG
END TYPE
DIM items(3)
DIM p AS Pair
v = 1
AddOne v
CALL AddOne(v)
PRINT v
CALL AddOne((v))
AddOne (v)
PRINT v
AddOne items(2)
PRINT items(2)
p.first = 5
Twice p.first
PRINT p.first
t$ = "x"
AddText t$, "y, z"
PRINT t$
PRINT TakeOne(v) + v
PRINT v
Outer v
PRINT v
PRINT LEN(p)
SUB AddOne (x)
    x = x + 1
END SUB
SUB Twice (n AS INTEGER)
    n = n * 2
END SUB
SUB AddText (s$, more$)
    s$ = s$ + more$
END SUB
FUNCTION TakeOne (x)
    x = x - 1
    TakeOne = 10
END FUNCTION
SUB Outer (y)
    AddOne y
    IF y > 0 THEN EXIT SUB
    y = -1
END SUB

' EXPECT:  3
' EXPECT:  3
' EXPECT:  1
' EXPECT:  10
' EXPECT: xy, z
' EXPECT:  12
' EXPECT:  2
' EXPECT:  3
' EXPECT:  6
