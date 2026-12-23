' Order of operators and forms of numbers. Checked against QB64 2.1.
PRINT 2 * 3 ^ 2
PRINT -2 ^ 2
PRINT 2 ^ -1 * 4
PRINT 7 \ 2 * 3
PRINT 10 MOD 3 * 2
PRINT 7.6 MOD 3
PRINT NOT 5 = 5
PRINT 70000& + 1
PRINT 1D2 + 2#
PRINT &O17
PRINT HEX$(-1)
c~& = 4000000000
PRINT c~&
x = 0
FOR i = 1 TO 10
    x = x + .1
NEXT i
PRINT x

' EXPECT:  18
' EXPECT: -4
' EXPECT:  2
' EXPECT:  1
' EXPECT:  4
' EXPECT:  2
' EXPECT:  0
' EXPECT:  70001
' EXPECT:  102
' EXPECT:  15
' EXPECT: FFFF
' EXPECT:  4000000000
' EXPECT:  1
