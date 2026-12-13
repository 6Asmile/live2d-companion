// Registered vector patterns in the same art coordinates as the stage.
// The inner unitard, warm-up vest, two thigh liners and shorts are separate
// surfaces. Their seams are tied to the rig, not to a screenshot of a pose.
'use strict';
module.exports=function training({paint,record}){
  const ink='#31364b',edge='#53404a',white='#fff7dc',pale='#c5e8df';
  const jade='#337478',accent='#d48156',skin='#854c3d';
  const torso=(name,swatch)=>record(name,paint(608,877,-207,-577,swatch),{});
  function mirror(g,center,draw){
    for(const sign of [1,-1]){
      g.save();g.translate(center,0);g.scale(sign,1);draw(sign);g.restore();
    }
  }
  // The shoulder bridge is fixed to the clavicle frame. The curved
  // armholes overlap the independent humerus caps by 25–35 art pixels.
  const yoke=({shape,grad,line,clip})=>{
    const bridge=shape('M468 607 L560 607 Q565 640 619 648 C680 652 694 667 701 708 Q711 758 662 799 H369 Q309 754 329 685 Q344 653 398 651 Q455 646 468 607Z',
      grad(405,618,404,769,'#cf826e','#efae90','#ffdfbd','#ffe7c9','#f4b698'),skin,3);
    clip(bridge,()=>{
      shape('M390 641 Q403 667 451 688 Q493 706 506 718 Q451 706 425 690 Q384 676 373 660Z','#b56e5f42');
      shape('M620 640 Q603 679 539 699 Q586 696 622 676Z','#99524538');
      line('M408 668 Q445 675 462 687 M559 688 Q581 675 613 672','#b062525e',2.4);
      line('M414 672 Q440 680 447 684 M581 681 L605 676','#fff4d8bf',2);
    });
  };
  // Only the shoulder bridge is visible in the opening of a fitted top.
  // Keep the measuring grid on the complete calibration outfit.
  torso('collar_bridge',yoke);
  torso('base_core',tools=>{
    yoke(tools);
    const {shape,grad,line,clip,g}=tools;
    const garment=shape('M389 656 L446 638 Q513 707 578 638 L640 656 Q630 724 680 765 C698 845 668 894 653 960 Q642 1029 672 1147 L692 1274 Q640 1322 512 1316 Q389 1324 335 1275 L355 1147 Q383 1047 373 960 C347 868 338 841 345 767 Q390 717 389 656Z',
      grad(344,841,679,841,'#182e3d','#235161','#3c6972','#427079','#356371','#234454','#19283a'),ink,3.5);
    clip(garment,()=>{
      shape('M321 715 Q405 794 383 870 L444 1070 L391 1170 H297Z','#132b405e');
      shape('M339 872 Q511 938 691 866 C640 900 640 984 650 1015 Q501 970 371 1021Z',
        grad(512,884,512,983,'#1839477f','#4a919914'));
      shape('M345 785 Q450 758 583 774 Q657 783 675 811 Q573 786 482 801 Q393 818 345 790Z','#abd9ca1d');
      line('M512 665 V1148 M356 922 Q512 957 668 922 M362 1089 Q512 1107 665 1089 M346 765 Q512 794 679 765','#97d2c98c',2);
      mirror(g,512,()=>{
        line('M110 649 C80 739 123 793 106 871 C84 941 94 1059 125 1134','#93cabd9c',2.6);
        line('M123 764 L123 783 M105 931 L105 953 M4 931 L4 949 M0 1011 H17',pale,2);
      });
    });
    line('M435 645 Q514 726 591 644','#20344d',12);
    line('M435 644 Q514 718 591 643',pale,3.3);
    line('M410 651 L436 643 M589 644 L619 651',accent,5.2);
  });
  torso('training_top',({shape,grad,line,clip,g})=>{
    const p=shape('M381 655 Q413 647 446 636 Q514 700 579 636 Q610 643 645 654 C636 698 654 737 686 766 Q710 812 682 888 C667 923 650 963 653 1000 Q657 1061 678 1122 Q528 1176 347 1123 Q371 1054 373 997 Q376 951 342 882 Q318 815 339 763 Q388 709 381 655Z',
      grad(332,854,691,824,'#b3adbd','#e2d9d4','#f9eddf','#fff7eb','#fff5e6','#f2e5d8','#e1d5ce','#a999a1'),edge,3.8);
    clip(p,()=>{
      // Softly lit ribs, compression at the waist and a shadow under the zip.
      shape('M319 846 Q360 862 392 872 C508 904 586 886 629 873 L696 852 Q669 943 649 1032 Q560 988 460 1017 L360 993Z',
        grad(503,876,490,1001,'#8b65714a','#ba95952d','#f5d4b501'));
      shape('M360 806 Q394 778 471 783 Q528 789 563 778 Q617 774 664 809 Q594 800 550 824 Q501 817 463 829 Q383 840 360 822Z',
         grad(509,786,502,838,'#fff9eb3d','#fffff57f','#fffdf000'));
      shape('M367 945 Q404 931 431 955 Q389 949 378 968 L404 974 L369 987Z','#b088813d');
      shape('M663 948 Q625 955 600 972 Q646 963 662 966 L626 985 L667 974Z','#8a645d36');
      shape('M376 1010 C411 1059 463 1082 556 1062 Q469 1093 368 1060Z','#b88b7a2c');
      mirror(g,512,sign=>{
        const side=shape('M99 639 L144 638 Q139 732 199 777 L186 1151 H108 Q140 1078 117 989 Q95 884 127 815 Q141 765 99 639Z',
          grad(110,924,185,926,sign>0?'#47797d':'#639894','#346369','#224657','#2b3146'),ink,2.5);
        clip(side,()=>{
          for(let y=736;y<1120;y+=8)for(let x=115+(y%16?0:3);x<174;x+=7){
            g.fillStyle='#dafff623';g.fillRect(x,y,1.65,2);
          }
          shape('M132 757 Q145 804 122 867 Q104 925 128 998 L173 1087 L180 717Z','#24435643');
        });
        line('M107 643 Q144 743 136 791 C134 838 103 862 125 988 Q149 1072 119 1139',white,4.7);
        line('M101 647 Q138 746 129 789 C127 838 95 870 118 988 Q140 1065 111 1139',accent,3.4);
        line('M138 653 Q132 718 184 774',ink,12);
        line('M137 657 Q131 712 184 772','#d7e7d8',3.2);
        line('M-1 702 Q60 701 106 678 M-1 704 V827','#a69991a3',1.8);
        line('M40 896 Q63 901 101 894 M104 1024 Q79 1035 67 1031','#9b766544',2.2);
        line('M54 808 Q90 802 101 815','#fffef4c9',3.5);
      });
      line('M355 1089 Q507 1121 668 1089 M356 1095 Q519 1125 673 1094','#84685979',1.8);
      line('M457 661 Q514 704 568 661','#a77666ae',9.5);
      // Small stitched crest and a short functional zip.
      shape('M583 745 Q595 730 603 747 Q594 757 582 775 Q573 756 560 746 Q565 731 583 745Z',jade,'#295159',1.8);
      shape('M581 747 L592 730 L587 754 L574 760Z','#e8b576');
      line('M512 668 V820','#80675684',8);
      line('M512 667 V820','#fff5dd',5.2);
      line('M512 668 V818','#625652',2.1);
      shape('M506 694 H518 L520 716 Q513 720 505 716Z',grad(504,690,521,720,'#fbecd5','#a66f43','#f7d478'),edge,1.8);
      line('M509 710 H516',white,1.6);
    });
    line('M437 640 Q512 720 589 640',ink,16);
    line('M437 640 Q512 719 589 640','#38656a',10);
    line('M437 638 Q512 714 589 638','#9ccabc',3);
  });
  // Inner shorts terminate in two separate knitted cuffs. The upper arc
  // is hidden within the yoke. The bottom arc follows each thigh axis.
  record('liner_leg',paint(248,213,124,54,({shape,line,grad,clip})=>{
    const p=shape('M-94 -37 Q-2 -51 95 -36 Q109 13 104 66 L100 134 C29 157 -49 155 -98 142 Q-103 30 -94 -37Z',
      grad(-96,0,103,0,'#1c283e','#27495b','#3f6774','#486e79','#2f5562','#1a3447'),ink,3.3);
    clip(p,()=>{
      shape('M-112 26 Q-75 70 31 56 Q85 50 117 24 L117 -74 H-112Z','#141d3e67');
      line('M-107 120 Q-20 136 105 113','#8cbbaf',3.2);
      line('M-105 130 Q-16 146 105 123','#d2eedd96',1.7);
      line('M61 -45 Q75 66 64 143 M68 -45 Q83 64 70 145','#91c5bd8a',1.7);
      line('M-95 97 Q-68 107 -42 99 M100 68 Q75 83 36 88','#bfd9c92d',3.1);
    });
  }),{origin:[124,54]});
  record('cover',paint(468,377,234,32,({shape,line,grad,clip,g})=>{
    const p=shape('M-156 -17 Q1 -6 156 -17 C172 22 208 97 210 188 Q193 211 101 224 Q40 228 0 220 Q-75 234 -133 220 Q-181 213 -210 188 C-209 90 -176 40 -156 -17Z',
      grad(-207,10,207,10,'#1b3547','#365865','#456c77','#2b4d60','#3e6975','#385d6b','#1a3146'),ink,3);
    clip(p,()=>{
      line('M-177 43 Q-2 61 177 43 M-212 148 Q0 162 212 148','#a3cabe96',2);
      line('M0 9 V211','#96bbb94d',2);
      mirror(g,0,()=>{line('M111 -24 C124 25 152 79 169 209','#8bbcb780',2.3);});
      const r=g.createLinearGradient(0,115,0,201);
      r.addColorStop(0,'#fff');r.addColorStop(1,'#ffffff00');
      g.save();g.globalCompositeOperation='destination-in';g.fillStyle=r;g.fillRect(-233,-29,466,352);g.restore();
    });
  }),{origin:[234,32]});
  record('practice_shorts',paint(502,410,251,42,({shape,line,grad,clip,g})=>{
    const p=shape('M-155 -27 Q0 -16 155 -27 C178 23 222 97 224 202 L228 305 Q160 337 23 333 Q12 332 9 323 L0 277 Q-7 293 -10 323 Q-12 332 -24 333 Q-148 339 -228 305 L-223 202 C-223 108 -193 43 -155 -27Z',
      grad(-221,133,221,133,'#1b2136','#39425b','#475570','#38415a','#272f47','#38445a','#475771','#373e55','#1d2137'),ink,3.8);
    clip(p,()=>{
      mirror(g,0,()=>{
        shape('M123 -17 Q201 92 181 146 L157 324 L251 326 L259 -18Z',grad(170,100,245,120,'#4d8988','#2d686e','#273b51'),ink,2.6);
        shape('M150 28 Q181 121 84 145 Q170 135 175 102Z','#17203765');
        line('M151 49 Q148 116 93 138','#96bab7',3.7);
        line('M146 49 Q144 112 91 132','#9fa4b87e',1.5);
        line('M145 13 Q202 86 185 161 L165 331',white,5.3);
        line('M140 13 Q196 86 179 161 L159 332',accent,4);
        shape('M26 202 Q70 220 113 214 Q80 218 22 247 Q54 222 26 202Z','#20283c7e');
        shape('M111 63 Q93 83 117 119 Q115 77 130 65 L149 51 L107 54Z','#1b24357d');
        line('M238 285 Q141 321 14 315',ink,13);
        line('M237 284 Q138 320 13 314','#deece1',5);
        line('M241 275 Q122 307 15 304','#99c6bec7',2.8);
        line('M236 297 Q131 334 11 327','#141833b6',2.4);
        line('M178 212 L206 202 M176 224 L206 214 M175 236 L206 226','#a5cfbe',4);
        line('M89 232 Q71 232 51 239','#7b809679',2);
      });
      shape('M-198 -54 H199 V26 Q0 66 -198 26Z',grad(-165,0,165,0,'#24283c','#40485d','#545e73','#3b485e','#1d2436'),ink,3.8);
      line('M-154 2 Q-3 21 154 2','#798a9e',1.5);
      for(let i=-160;i<165;i+=7){
        const y=12-i*i/2714;
        line('M'+i+' '+y+' l1 17','#8694a140',2);
      }
      shape('M-21 -4 L21 -4 L17 29 Q1 32 -17 29Z',jade,ink,2.3);
      line('M-10 9 L0 20 L10 8',pale,4);
      line('M0 54 Q-5 128 2 196','#15182a83',2.6);
    });
  }),{origin:[251,42]});
};

