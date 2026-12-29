; brass1.asm: the source of brass1, the DSP voice the astatdsp page loads (Voices tab). Ours: written for this project by
; Jonno Downes and Claude, MIT licensed (LICENSE in this repo), but for
; two parts that follow Novation's OS 2.1.02: the start-up (58 words are the same as its P:0x10F-0x148, and a few before them)
; and part of the handshake with the H8 (its P:0x3F0-0x411). Both are marked below. The exponential table it
; needs at Y:0x200 is computed by the page (src/dsp/blob.ts expTable), not taken from the stock OS.
; Assembled by tools/make_brass1.py with dspasm (a two-pass assembler around the dsp56300 emulator's line assembler) into
; src/dsp/brass1.ts. Below, unchanged, the file as it is in our own working tree (poly.asm, not public, 26 Dec 2026).
;
; brass1: an 8-voice polyphonic synth voice for the A-Station's DSP56362, played by the stock H8 OS unchanged (its
; keys, knobs, MIDI and arp), through the stock host protocol. Ours; assembled by dspasm. Aimed at a bright brass
; (three detuned saws a voice, a resonant 24 dB low-pass swept by the mod envelope, voices spread left and right,
; a stereo chorus, a reverb); the panel
; sets every amount. Untested on
; the unit: emulated only (poly_test.py).
;
; What it reads, per voice v (our voice map, not public; X block X:0x1A + 0x51v, Y block Y:0x47 + 0x1Ev):
;   X:0x1A control word (bit 7 trigger: copied to the flags Y:0x51, bit 7 cleared), osc 1-3 pitch X:0x1F /
;   X:0x2A / X:0x35 (+ drift X:0x25 / 0x30 / 0x3B), osc 1-3 level X:0x3F / X:0x3E / X:0x3D, resonance X:0x43, cutoff X:0x44, mod env -> cutoff X:0x45, key
;   tracking X:0x4A, amp env X:0x52-0x56 (level, A, D, R, S), voice level X:0x57, mod env X:0x58-0x5C, note X:0x67.
;   The waves are always saws; LFO 1 to pitch (a triangle; the wheel through the H8's depth words); not used yet:
;   noise, FM, LFO 2, glide, and the effects but the chorus and reverb.
; What it keeps where the H8 reads it back (read-backs have no timeout on the H8: each must be answered):
;   Y:0x51 flags (gates bit 3 amp / bit 4 mod; attack bits 0 / 1 cleared when the attack ends), Y:0x5E the voice's
;   pitch in X:0x67's units (no glide: the note itself), Y:0x60 the amp envelope (0 = voice free), Y:0x61 the mod
;   envelope, Y:0x2B 1 -> 3 (a program load is done), Y:0x3C 0 (no input meter); both cleared at the init.
; Known window, as stock's P:0x453 (probably): a note on and its note off inside one 16-frame tick lose the note off
; (the trigger copies the control word over the flags after it); the voice then holds until it is stolen.
; Pitch as the stock engine: P = osc word + note x 2/3; table Y:0x200 (2^(i/512), sent by the H8 or with the blob),
; index (P >> 10) & 0x1FF, octave P >> 19, increment = table >> (15 - octave). Cutoff the same scale, CUTOFS higher.
; Envelopes and coefficients run every 16th frame (3.04 kHz, the stock control rate, so the H8's rates mean what
; they mean to the stock engine); the oscillators and the filter (Chamberlin state variable) every frame.
; Our state: X:0x1400 + 8v (phases, increments, amp, filter coefficients), Y:0x1400 + 8v (two filter stages); away from
; everything the H8 writes (X:0-0x3EA, Y:0-0x7FF).

NV      equ     8
XB0     equ     $1a                     ; voice 0's X block
XSTR    equ     $51
YB0     equ     $47                     ; voice 0's Y block
YSTR    equ     $1e
ST0     equ     $1400                   ; our state, 8 words a voice in X and in Y
FRAMES  equ     $1440                   ; Y: frame counter
CUTOFS  equ     $200000                 ; cutoff offset: 4 octaves, the stock engine's own (its Y:2, set at P:0x16C)
QBW     equ     $5a8279                 ; filter stage 1 damping: 2q = 1.414 (Butterworth)
OUTW    equ     $1441                   ; Y: the left sample for the next interrupt
CHW     equ     $1442                   ; Y: chorus write index 0..511
CHPH    equ     $1443                   ; Y: chorus LFO phase
OUTR    equ     $1444                   ; Y: the right sample for the next interrupt
SUMA    equ     $1445                   ; Y: the even voices this frame
SUMB    equ     $1448                   ; Y: the odd voices this frame
DRYL    equ     $1446                   ; Y: this frame's dry left
DRYR    equ     $1447                   ; Y: this frame's dry right
CHBUF   equ     $1200                   ; X:0x1200-0x13FF: the chorus delay ring (free internal RAM)
RVT     equ     $1480                   ; X: reverb line indexes, 6 (combs 0-3, allpass left, allpass right)
RVL     equ     $1488                   ; X: their lengths, clamped (RVT + 8)
RVGK    equ     $1490                   ; X: the combs' feedbacks, 4
RVSUM   equ     $1449                   ; Y: the combs' sum this frame
RVIN    equ     $144a                   ; Y: the reverb input this frame
RVAP    equ     $144b                   ; Y: an allpass input
REVL    equ     $144c                   ; Y: the reverb left
REVR    equ     $144d                   ; Y: the reverb right
MONO    equ     $144e                   ; Y: the dry mono mix
RVF     equ     $1450                   ; Y: the combs' damping states, 4
RVS2    equ     $144f                   ; Y: the combs' alternating sum (the right side's)
RVBASE  equ     $20000                  ; external Y: 6 lines of 0x800 words from here (the stock engine's delay area)
RDAMP   equ     $59999a                 ; comb damping: a one-pole low-pass in the loop, 0.7 (0.4 left the tail 8 dB under the record above 4 kHz, 26 Dec)
FMAX    equ     $7f0000                 ; filter coefficient limit: f^2 + 2qf < 4 holds for f < 1 at any stock damping (q <= 0.71); 0.75 capped the cutoff near 5.9 kHz, which the record (26 Dec) is brighter than

        org     p:$0
        bset    #4,x:<<$ffffc2          ; HF3: busy until the init is done (stock P:0)
        jmp     start

        org     p:$3e
        jsr     isr                     ; ESAI transmit last slot: once per frame (stock P:0x3E)

        org     p:$100
start:
        movep   #>$d0006,x:<<M_PCTL     ; PLL: stock value
        movep   #>$2,x:<<M_BCR
        movep   #>$20731,x:<<M_AAR0     ; external X/Y memory at 0x20000, as stock
        move    #$0,sp
        move    #$0,sc
        nop
        clr     a
        move    #>$1400,r0              ; our state, the frame counter and the reverb's: X and Y 0x1400-0x149F
        do      #$a0,clr1
        move    a,x:(r0)
        move    a,y:(r0)+
clr1:
        move    #>$40,r0                ; the H8-facing Y words: Y:0x40-0x13F (output, flags, envelopes)
        do      #$100,clr2
        move    a,y:(r0)+
clr2:
        move    #>XB0,r0                ; the voice blocks X:0x1A-0x2A1: after a reset they may hold the stock
        do      #$288,clr3              ; engine's words, and a stale trigger bit would play them
        move    a,x:(r0)+
clr3:
        move    a,y:>$2b                ; read back by the H8 every main-loop pass (R1)
        move    a,y:>$3c                ; and on two UTILITY pages (R5): no input meter here
        move    #>$400000,x0            ; master volume until the H8 sends one (it does when the knob moves)
        move    x0,x:>$13
        move    x0,x:>$3cb              ; chorus send, rate, depth, centre until the H8 sends its effects words
        move    #>$473b,x0              ; (any program edit sends them all, voice map K1; booted values but the send)
        move    x0,x:>$3c5
        move    #>$26,x0
        move    x0,x:>$3c8
        move    #>$110,x0
        move    x0,x:>$3c9
        move    #>CHBUF,r0
        do      #$200,clr4
        move    a,x:(r0)+
clr4:
        move    #>RVBASE,r0             ; the reverb lines (external, 2 wait states: 0.4 ms of the init)
        move    #>$3000,x0              ; (a do count over 0xFFF from a register)
        do      x0,clr5
        move    a,y:(r0)+
clr5:
        move    #>$180000,x0            ; reverb send, decay and lengths until the H8 sends its effects words
        move    x0,x:>$3ce              ; (booted values but the send)
        move    #>$392800,x0
        move    x0,x:>$3d0
        move    #>RVL,r0                ; our line lengths (Freeverb's tunings for 48.6 kHz: mutually inharmonic; the
        move    #>$6f7,x0               ; H8's twelve words are a geometric series, 1,483 to 397, and 1,483 is 8 periods
        move    x0,x:(r0)+              ; of C4: as comb lengths one rang on this song's C chords, and both sides then
        move    #>$6b5,x0               ; carried it, L/R correlation -0.72; modelled in numpy, 26 Dec)
        move    x0,x:(r0)+
        move    #>$620,x0
        move    x0,x:(r0)+
        move    #>$580,x0
        move    x0,x:(r0)+
        move    #>$265,x0               ; allpass left 613
        move    x0,x:(r0)+
        move    #>$1e6,x0               ; allpass right 486
        move    x0,x:(r0)+
        jsr     rvctl
        ; from here the stock init, word for word (P:0x10F-0x148), as tone.asm
        bclr    #$4,x:<<M_HPCR
        bset    #$0,x:<<M_HPCR
        movep   #>$c000,x:<<M_HDDR      ; host GPIO 14/15 outputs, low: no phantom note-60 triggers (voice map R9)
        movep   #>$0,x:<<M_HDR
        movep   #>$285ac4,x:<<M_DCR0
        movep   #>$2,x:<<M_DCO0
        movep   #>$ffffa8,x:<<M_DSR0
        movep   #>$3e,x:<<M_DDR0
        movep   #>$286251,x:<<M_DCR1
        movep   #>$2,x:<<M_DCO1
        movep   #>$ffffa4,x:<<M_DDR1
        movep   #>$40,x:<<M_DSR1
        bset    #$17,x:<<M_DCR0
        bset    #$17,x:<<M_DCR1
        movep   #>$2882c4,x:<<M_DCR5
        movep   #>$3e8,x:<<M_DCO5
        movep   #>$ffffc6,x:<<M_DSR5
        movep   #>$0,x:<<M_DDR5
        movep   #>$e54302,x:<<M_TCCR
        movep   #>$807d00,x:<<M_TCR
        movep   #>$54302,x:<<M_RCCR
        movep   #>$7d00,x:<<M_RCR
        movep   #>$40,x:<<M_SAICR
        movep   #>$f8,x:<<M_PCRC
        movep   #>$ffb,x:<<M_PRRC
        movep   #>$0,x:<<M_TX4
        movep   #>$807d10,x:<<M_TCR
        movep   #>$7d01,x:<<M_RCR
        movep   #>$1,x:<<M_IPRP
        andi    #$7c,mr
        movep   #>$3,x:<<M_PDRC
        bclr    #4,x:<<$ffffc2          ; HF3 clear: ready
idle:
        jmp     idle

isr:
        ; first the output: last frame's sample, and the audio DMA re-aimed, at the start of the interrupt as the stock
        ; ISR does (P:0x412). At the end of a long interrupt the next frame's first slot could be fetched before the
        ; re-aim (on the unit 26 Dec a flat 1-8 kHz component the emulator did not show; this is the suspected cause)
        move    y:>OUTW,x0
        move    x0,y:>$40
        move    y:>OUTR,x0
        move    x0,y:>$41
        movep   #>$3e,x:<<M_DDR0
        movep   #>$40,x:<<M_DSR1
        ; the stock host handshake (P:0x3F0-0x411), as tone.asm
        jset    #4,x:<<$ffffc2,hs_addr
        jclr    #3,x:<<$ffffc3,hs_done
        bclr    #23,x:<<M_DCR5
        bset    #4,x:<<$ffffc2
        jmp     hs_done
hs_addr:
        jclr    #0,x:<<$ffffc3,hs_done
        movep   x:<<$ffffc6,x0
        move    x0,a
        and     #>$7fff,a
        jset    #23,x0,hs_read
        jset    #15,x0,hs_y
        movep   a1,x:<<M_DDR5
        movep   #>$a882c0,x:<<M_DCR5
        bclr    #4,x:<<$ffffc2
        jmp     hs_done
hs_y:
        movep   a1,x:<<M_DDR5
        movep   #>$a882c4,x:<<M_DCR5
        bclr    #4,x:<<$ffffc2
        jmp     hs_done
hs_read:
        move    a1,r4
        movep   a1,x:<<M_DDR5           ; following data words land at Y:address (voice map R1 note)
        movep   #>$a882c4,x:<<M_DCR5
        bclr    #4,x:<<$ffffc2
        move    y:(r4),x0
        movep   x0,x:<<$ffffc7
hs_done:
        ; ---- control: voice v on frame v of every 16 (v = 0..7), the program-load answer on frame 8
        move    y:>FRAMES,a
        move    #>$1,x0
        add     x0,a
        and     #>$f,a                  ; kept mod 16: a counter that ran on would turn negative after 2^23 frames
        move    a1,y:>FRAMES            ; (172 s), and a2 would then break every compare below (R14 review)
        move    a1,a                    ; a = 0..15, a2 and a0 clear
        jsr     control
        ; ---- audio: even voices summed into A, odd into B; left = A + B/4, right = B + A/4: the H8 hands voices out
        ; in turn, so the notes of a chord alternate sides (as an OB-Xa's per-voice pan; 26 Dec the record's L/R
        ; correlation was about 0.1 against our 0.7)
        clr     b
        move    b,y:>SUMA
        move    b,y:>SUMB
        move    #>XB0,r0
        move    #>XSTR,n0
        move    #>ST0,r6
        move    #>$8,n6
        do      #$4,v_pair
        move    y:>SUMA,b
        jsr     vbody                   ; an even voice
        move    b,y:>SUMA
        move    y:>SUMB,b
        jsr     vbody                   ; an odd voice
        move    b,y:>SUMB
v_pair:
        move    y:>SUMB,x1              ; B
        move    y:>SUMA,x0              ; A
        move    #>$200000,y0            ; 1/4 (1/2 measured 0.82 L/R correlation with the chorus off: narrower than the aim)
        move    x0,a
        mac     x1,y0,a                 ; left = A + B/4
        move    x1,b
        mac     y0,x0,b                 ; right = B + A/4
        asl     a                       ; x2 (+6 dB): one note then peaks as the stock engine's (unit, 26 Dec)
        asl     b
        move    a,x0                    ; limited (saturates rather than wraps when a thick chord sums past 1)
        move    b,x1
        move    x0,y:>DRYL
        move    x1,y:>DRYR
        move    x0,a
        add     x1,a
        asr     a
        move    a,x0                    ; the chorus takes (left + right) / 2
        move    x0,y:>MONO
        jsr     reverb                  ; and so does the reverb
        move    y:>MONO,x0
        ; ---- stereo chorus, from the stock effects words: the dry mix into a 512-word ring; two taps at centre
        ; X:0x3C9 +/- depth X:0x3C8 x a triangle (rate X:0x3C5 per 16 frames), opposite for left and right, each
        ; linearly interpolated; each side = dry + send X:0x3CB x its tap
        move    y:>CHW,a
        move    #>$1,y0
        add     y0,a
        and     #>$1ff,a
        move    a1,y:>CHW
        move    a1,n7
        move    #>CHBUF,r7
        nop
        move    x0,x:(r7+n7)
        move    x:>$3c5,b
        rep     #$4
        asr     b
        move    y:>CHPH,a
        add     b,a
        move    a1,y:>CHPH              ; wraps at 24 bits
        move    a1,a
        abs     a
        asl     a
        move    #>$800000,x0            ; -1.0
        add     x0,a                    ; the triangle: 2|phase| - 1
        move    a,y0                    ; t (limited)
        jsr     ctap
        move    #>OUTW,r6
        move    #>DRYL,r5
        move    #>REVL,r4
        jsr     cmix
        move    y0,a
        neg     a
        move    a,y0                    ; -t for the right
        jsr     ctap
        move    #>OUTR,r6
        move    #>DRYR,r5
        move    #>REVR,r4
        jsr     cmix
        rti

; vbody: one voice into b (r0 its X block, r6 its state; both stepped to the next voice). Osc 1-3: saws, mixed by
; the panel's levels
vbody:
        move    x:(r6),a
        move    x:(r6+$2),x0
        add     x0,a
        move    a1,x:(r6)
        move    a1,x0
        move    x:(r0+$25),y0           ; X:0x3F osc 1 level
        mpy     y0,x0,a
        move    a,x1
        move    x:(r6+$1),a
        move    x:(r6+$3),x0
        add     x0,a
        move    a1,x:(r6+$1)
        move    a1,x0
        move    x:(r0+$24),y0           ; X:0x3E osc 2 level
        mpy     y0,x0,a
        add     x1,a
        move    a,x1                    ; osc 1 + osc 2
        move    x:(r6+$5),a             ; osc 3: a third saw (phase X:(r6+5), increment Y:(r6+4))
        move    y:(r6+$4),x0
        add     x0,a
        move    a1,x:(r6+$5)
        move    a1,x0
        move    x:(r0+$23),y0           ; X:0x3D osc 3 level
        mpy     y0,x0,a
        add     x1,a                    ; a = the voice's input to the filter
        ; two state-variable low-pass stages (24 dB/oct, as the stock filter): low += f band; high = in - low - 2q band;
        ; band += f high. Stage 1 damped as Butterworth (2q = 1.414), stage 2 with the panel's resonance
        move    a,x1
        move    y:(r6),a                ; low 1
        move    y:(r6+$1),y1             ; band 1
        move    x:(r6+$6),y0             ; f
        mac     y1,y0,a
        move    a,y:(r6)
        move    a,x0                    ; low 1
        move    x1,a
        sub     x0,a
        move    #>QBW,x1
        mac     -y1,x1,a
        mac     -y1,x1,a
        move    a,x1                    ; high 1 (limited)
        move    y1,a
        mac     x1,y0,a
        move    a,y:(r6+$1)
        move    x0,x1                   ; stage 2 in = low 1
        move    y:(r6+$2),a             ; low 2
        move    y:(r6+$3),y1            ; band 2
        mac     y1,y0,a
        move    a,y:(r6+$2)
        move    a,x0                    ; low 2, for the output
        move    x1,a
        sub     x0,a
        move    x:(r6+$7),x1             ; q
        mac     -y1,x1,a
        mac     -y1,x1,a
        move    a,x1                    ; high 2 (limited)
        move    y1,a
        mac     x1,y0,a
        move    a,y:(r6+$3)
        ; out += low x amp
        move    x:(r6+$4),y0
        mac     y0,x0,b
        move    (r0)+n0
        move    (r6)+n6
        rts

; cmix: a = a tap; y:(r6) = (y:(r5), this side's dry + send x tap + y:(r4), its reverb) x master volume
cmix:
        move    a,x0
        move    x:>$3cb,y1
        move    y:(r5),a
        mac     x0,y1,a
        move    y:(r4),x0
        add     x0,a
        move    a,x0                    ; limited
        move    x:>$13,y1
        mpy     x0,y1,a
        move    a,y:(r6)
        rts

; Known (R14 review): the ring is not cleared at a program change, so up to 10 ms of the last program's sound can
; come back through the chorus; and a non-chorus effects type sends depth/centre words that pin both taps at the clamp.
; ctap: y0 = t (-1..1) -> a = the ring at delay centre + depth x t, interpolated. Uses x0, x1, y1, b, r7, n7.
ctap:
        move    x:>$3c8,x0              ; depth, samples (an integer)
        mpy     y0,x0,a                 ; a1 = floor(depth x t), a0 = the fraction (unsigned)
        move    a0,b
        lsr     b
        move    b1,x1                   ; fraction / 2 (0..0x7FFFFF)
        move    a1,b
        move    x:>$3c9,x0              ; centre, samples
        add     x0,b
        move    #>$1,x0
        cmp     x0,b
        jge     ct_lo
        move    x0,b
        clr     a                       ; at a clamp the fraction is meaningless (R14 review): weight 0
        move    a1,x1
ct_lo:
        move    #>$1fd,x0
        cmp     x0,b
        jle     ct_hi
        move    x0,b
        clr     a
        move    a1,x1
ct_hi:
        move    y:>CHW,a
        sub     b,a
        and     #>$1ff,a                ; write index - delay
        move    a1,n7
        move    #>CHBUF,r7
        nop
        move    x:(r7+n7),y1            ; s0: at the delay
        move    #>$1,x0
        sub     x0,a
        and     #>$1ff,a
        move    a1,n7
        nop
        move    x:(r7+n7),a             ; s1: one sample older
        sub     y1,a
        move    a,x0
        mpy     x1,x0,a                 ; (s1 - s0) x fraction / 2
        asl     a
        add     y1,a
        rts

; ---- control (a1 = frame mod 16): voices 0-7 one a frame (each every 16 frames, the stock control rate), then on
; frame 8 the program-load answer. One voice a frame keeps the interrupt well inside its 2,304 cycles.
control:
        move    #>NV,x0
        cmp     x0,a
        jlt     c_voice
        jne     c_rv
        move    y:>$2b,a
        move    #>$1,x0
        cmp     x0,a
        jne     c_end
        move    #>$3,x0
        move    x0,y:>$2b               ; Y:0x2B 1 -> 3: the program load is done (voice map R1)
c_end:
        rts
c_rv:
        move    #>$9,x0
        cmp     x0,a
        jne     c_end
        jmp     rvctl                   ; frame 9: the reverb's lengths and feedback (returns from control)
c_voice:
        move    #>XB0,r0
        move    #>YB0,r1
        move    #>ST0,r6
        move    #>XSTR,n0
        move    #>YSTR,n1
        move    #>$8,n6
        tst     a
        jeq     voice
        move    a1,x1
        do      x1,c_step
        move    (r0)+n0
        move    (r1)+n1
        move    (r6)+n6
c_step:

voice:
        ; trigger: control word bit 7 -> flags, bit 7 cleared
        move    x:(r0),a
        jclr    #7,a1,v_env
        and     #>$ffff7f,a
        move    a1,x:(r0)
        move    a1,y:(r1+$a)
        jclr    #8,a1,v_env             ; control bit 8: restart LFO 1's delay fade (as stock, voice map F5)
        clr     b
        move    b,y:(r1+$10)
v_env:
        lua     (r0+$38),r2             ; amp env X:0x52-0x56
        lua     (r1+$19),r3             ; Y:0x60
        lua     (r1+$a),r5              ; Y:0x51 flags
        move    #>$8,x1                 ; gate bit 3
        move    #>$1,y1                 ; attack bit 0
        jsr     env
        lua     (r0+$3e),r2             ; mod env X:0x58-0x5C
        lua     (r1+$1a),r3             ; Y:0x61
        move    #>$10,x1                ; gate bit 4
        move    #>$2,y1                 ; attack bit 1
        jsr     env
        ; amp = amp env x voice level
        move    y:(r1+$19),x0
        move    x:(r0+$3d),y0           ; X:0x57
        mpy     y0,x0,a
        move    a,x:(r6+$4)
        ; LFO 1 (from the stock words): phase Y:0x52 += rate X:0x5D a tick; a triangle (whatever the wave word X:0x5F
        ; says: its mapping is not traced); x the delay fade Y:0x57, which rises by X:0x61 a tick to 1 and restarts at a
        ; trigger; out at Y:0x62 (the stock engine's place). Its depth into each osc's pitch is X:0x21 / 0x2C / 0x37,
        ; which the H8 computes with the mod wheel, aftertouch and breath in it (voice map V8, K8): the wheel works
        move    y:(r1+$b),a
        move    x:(r0+$43),x0
        add     x0,a
        move    a1,y:(r1+$b)            ; wraps at 24 bits
        move    a1,a
        abs     a
        asl     a
        move    #>$800000,x0
        add     x0,a                    ; 2|phase| - 1
        move    a,x1                    ; the triangle (limited)
        move    y:(r1+$10),a
        move    x:(r0+$47),x0
        add     x0,a
        move    a,y:(r1+$10)            ; the fade, limited at 1 by the move
        move    y:(r1+$10),y0
        mpy     x1,y0,a
        move    a,y:(r1+$1b)            ; LFO 1 out
        ; note: X:0x67 x 2/3; answered as the voice's pitch at Y:0x5E (no glide)
        move    x:(r0+$4d),x0
        move    x0,y:(r1+$17)
        move    #>$555555,y0
        mpy     y0,x0,a
        move    a1,y1                   ; y1 = the note on the pitch scale
        move    x:(r0+$5),a             ; X:0x1F osc 1 pitch
        add     y1,a
        move    x:(r0+$b),x0            ; + X:0x25 its drift (the H8's per-voice random x drift, byte 2)
        add     x0,a
        move    y:(r1+$1b),x0           ; + LFO 1 x X:0x21
        move    x:(r0+$7),y0
        mac     y0,x0,a
        jsr     expo
        move    a1,x:(r6+$2)
        move    x:(r0+$10),a            ; X:0x2A osc 2 pitch
        add     y1,a
        move    x:(r0+$16),x0           ; + X:0x30 its drift
        add     x0,a
        move    y:(r1+$1b),x0           ; + LFO 1 x X:0x2C
        move    x:(r0+$12),y0
        mac     y0,x0,a
        jsr     expo
        move    a1,x:(r6+$3)
        move    x:(r0+$1b),a            ; X:0x35 osc 3 pitch
        add     y1,a
        move    x:(r0+$21),x0           ; + X:0x3B its drift
        add     x0,a
        move    y:(r1+$1b),x0           ; + LFO 1 x X:0x37
        move    x:(r0+$1d),y0
        mac     y0,x0,a
        jsr     expo
        move    a1,y:(r6+$4)
        ; filter: cutoff + mod env x depth + key tracking x note, on the pitch scale
        move    x:(r0+$2a),a            ; X:0x44
        move    #>CUTOFS,x0
        add     x0,a
        move    y:(r1+$1a),x0           ; mod env
        move    x:(r0+$2b),y0           ; X:0x45 depth, applied twice: the stock word reaches only about 0.17 at
        mac     y0,x0,a                 ; CC 107 = 104, and on 26 Dec the record's sweep went about an octave higher
        mac     y0,x0,a
        move    x:(r0+$30),x0           ; X:0x4A key tracking
        mac     x0,y1,a
        jsr     expo                    ; the cutoff as a phase increment
        move    a1,x0
        move    #>$6487ed,y0            ; f = 2 pi fc / Fs = increment x pi = (increment x pi/4) << 2
        mpy     y0,x0,a
        asl     a
        asl     a
        move    #>FMAX,x0
        cmp     x0,a
        jle     v_f
        move    x0,a
v_f:
        move    a1,x:(r6+$6)
        move    x:(r0+$29),x0           ; X:0x43 resonance: stock's damping (0x59CB00 none .. 0x0A9B00 high)
        move    x0,x:(r6+$7)
        rts

; env: r2 -> X: level, attack, decay, release, sustain; r3 -> Y: the envelope; r5 -> Y: flags; x1 gate mask,
; y1 attack mask. Attack linear to the level; decay exponential to level x sustain; release exponential to 0.
env:
        move    y:(r5),a
        and     x1,a
        jeq     e_rel
        move    y:(r5),a
        and     y1,a
        jeq     e_dec
        move    y:(r3),a
        move    x:(r2+$1),x0             ; attack rate
        add     x0,a
        move    x:(r2),x0               ; level
        cmp     x0,a
        jlt     e_st
        move    x0,a
        move    a,y:(r3)
        jclr    #0,y1,e_m               ; attack done: clear its bit in place (never toggle: a note off may have
        bclr    #0,y:(r5)               ; cleared the word since it was read)
        rts
e_m:
        bclr    #1,y:(r5)
        rts
e_dec:
        move    x:(r2+$4),x0             ; sustain
        move    x:(r2),y0               ; level
        mpy     y0,x0,a                 ; target
        move    y:(r3),b
        sub     b,a
        move    a,x0
        move    x:(r2+$2),y0             ; decay rate
        mac     y0,x0,b
        move    b,a
        jmp     e_st
e_rel:
        move    y:(r3),x0
        move    x0,a
        move    x:(r2+$3),y0             ; release rate
        mac     -y0,x0,a
        move    #>$80,x0
        cmp     x0,a
        jge     e_st
        clr     a
e_st:
        move    a,y:(r3)
        rts

; expo: a = P on the pitch scale -> a1 = phase increment (24-bit phase a frame). Uses b, x0, r4, n4.
expo:
        tst     a
        jge     x_pos
        clr     a
x_pos:
        move    #>$7fffff,x0
        cmp     x0,a
        jle     x_ok
        move    x0,a
x_ok:
        ; as the stock engine does it (P:0x530-0x537): the index and the octave by multiplies, then one shift. The
        ; loops this replaces (rep 10, rep 19, rep up to 15) made voice-control frames nearly overrun (R14 review)
        move    a1,x0                   ; P, 0..0x7FFFFF
        mpy     x0,#$a,b                ; b1 = P >> 10
        mpy     x0,#$13,a               ; a1 = P >> 19, the octave 0..15
        and     #>$1ff,b
        move    b1,n4
        move    #>$200,r4
        add     #<$9,a                  ; octave + 9
        clr     b
        move    y:(r4+n4),b0            ; 2^(i/512) x 0x400000, in b0
        asl     a1,b,a                  ; a1 = table << (octave + 9) >> 24 = table >> (15 - octave)
        rts

; ---- reverb (ours; send X:0x3CE and decay X:0x3D0 from the stock effects words): four combs in parallel (lengths
; ours, in RVL), each with a damping low-pass in its loop and a feedback that gives all four one decay time; combs 0+2
; then an allpass to the left, 1+3 and another to the right. Input: the dry mono x send / 4. Lines in external Y from
; RVBASE (the stock engine's delay area), 0x800 words each.
; reverb: x0 = the dry mono -> Y:REVL, Y:REVR. Uses a, b, x0, x1, y0, y1, r1, r3, r4.
reverb:
        move    x:>$3ce,y0
        mpy     y0,x0,a
        asr     a
        asr     a
        move    a,y:>RVIN
        clr     a
        move    a,y:>RVSUM
        move    a,y:>RVS2
        move    #>RVT,r1
        move    #>RVF,r4
        move    #>RVGK,r2
        move    #>RVBASE,b
        jsr     comb                    ; combs 0 and 2 to the left, 1 and 3 to the right (disjoint: modelled
        jsr     rv_l                    ; L/R correlation within +/-0.23 and the mono sum within 1 dB, 26 Dec)
        move    #>$20800,b
        jsr     comb
        jsr     rv_r
        move    #>$21000,b
        jsr     comb
        jsr     rv_l
        move    #>$21800,b
        jsr     comb
        jsr     rv_r
        move    y:>RVSUM,x0
        move    #>$22000,b             ; RVBASE + 0x2000; r1 is now RVT + 4: the left allpass
        jsr     allp
        move    a,y:>REVL
        move    y:>RVS2,x0
        move    #>$22800,b             ; RVBASE + 0x2800, RVT + 5: the right allpass
        jsr     allp
        move    a,y:>REVR
        rts

; rv_l / rv_r: x0 (the comb's delayed sample, as comb leaves it) into Y:RVSUM (left) / Y:RVS2 (right)
rv_l:
        move    y:>RVSUM,a
        add     x0,a
        move    a,y:>RVSUM
        rts
rv_r:
        move    y:>RVS2,a
        add     x0,a
        move    a,y:>RVS2
        rts

; rtap: r1 -> X: a line's index (its clamped length at X:(r1+8)), b1 = its base -> r3 = the oldest sample's address
; (read it, then write the new one there: a delay of the length); the index advanced, r1 to the next line
rtap:
        move    x:(r1),a
        move    #>$1,x0
        add     x0,a
        move    x:(r1+$8),x0
        cmp     x0,a
        jlt     rt_ok
        clr     a
rt_ok:
        move    a1,x:(r1)+
        and     #>$7ff,a                ; inside the line whatever the index word holds (R14 review)
        add     b,a
        move    a1,r3
        rts

; comb: as rtap, r4 -> Y: its damping state, r2 -> X: its feedback (both advanced); leaves x0 = its output; writes
; in + g_k x damped
comb:
        jsr     rtap
        nop
        move    y:(r3),x0               ; the delayed sample
        move    y:(r4),a                ; damping: f += d (y - f)
        move    x0,b
        sub     a,b
        move    b,x1
        move    #>RDAMP,y0
        mac     x1,y0,a
        move    a,y:(r4)+
        move    a,x1
        move    x:(r2)+,y0              ; its feedback g_k
        move    y:>RVIN,a
        mac     x1,y0,a
        move    a,y:(r3)                ; limited
        rts

; allp: x0 = in, as rtap -> a = out (Schroeder allpass, g = 1/2: buffer in + g x delayed, out delayed - in)
allp:
        move    x0,y:>RVAP
        jsr     rtap
        nop
        move    y:(r3),x1
        move    y:>RVAP,a
        move    #>$400000,y0
        mac     x1,y0,a
        move    a,y:(r3)
        move    y:>RVAP,b
        neg     b
        add     x1,b
        move    b,a
        rts

; rvctl (frame 9 of 16, and the init): g = decay X:0x3D0 + 0.4, clamped to 0..0.93 (ours: the stock engine's use of
; the word is not traced); then each comb's g_k = 1 - (1 - g) x L_k / 1024, so all four decay at the same rate per
; second (one g for all let the longest ring 15 dB over the others in the tail; modelled, 26 Dec)
rvctl:
        move    x:>$3d0,a
        move    #>$333333,x0
        add     x0,a
        tst     a
        jge     rv_pos
        clr     a
rv_pos:
        move    #>$770000,x0
        cmp     x0,a
        jle     rv_g
        move    x0,a
rv_g:
        move    a1,x0
        move    #>$7fffff,a
        sub     x0,a
        move    a1,y1                   ; h = 1 - g
        move    #>RVL,r1
        move    #>RVGK,r2
        do      #$4,rv_k
        move    x:(r1)+,x0              ; L_k (an integer)
        mpy     x0,y1,a                 ; a1:a0 = L_k x h, the point between them
        rep     #$d
        asl     a                       ; a = L_k x h / 1024 as a fraction: (L h) x 2^13 (at most 1.99 for L 2040)
        move    #>$7fffff,b
        sub     a,b
        tst     b
        jge     rv_ok
        clr     b
rv_ok:
        move    b1,x:(r2)+
rv_k:
        rts
