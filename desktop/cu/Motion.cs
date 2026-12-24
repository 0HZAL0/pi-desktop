// A gesture lives entirely inside one call. Keep UI Automation calls outside
// the timed section so a slow accessibility provider cannot hold a key down.
public static partial class PiWindow {
    [StructLayout(LayoutKind.Sequential)]
    struct CursorPoint {public int x,y;}
    [DllImport("user32.dll")] static extern bool GetCursorPos(out CursorPoint p);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Box rect);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr h,ref CursorPoint p);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref CursorPoint p);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code,uint type);
    static readonly object heldLock=new object();
    static readonly List<Input> releases=new List<Input>();
    static volatile bool ending;
    static object SurfaceInfo(){
        ReadyForInput();
        var dpi=PhysicalPixels();
        try{
            Box client;
            var origin=new CursorPoint();
            if(!GetClientRect(hwnd,out client)||!ClientToScreen(hwnd,ref origin)||client.Width<=0||client.Height<=0)
                throw new InvalidOperationException("无法核实目标窗口客户区");
            var display=MonitorFromWindow(hwnd,2);
            var monitor=Screens().Find(delegate(Display d){return d.handle==display;});
            if(monitor==null)throw new InvalidOperationException("窗口所在屏幕已变化");
            var bounds=monitor.data.bounds;
            var p=Cursor();
            var cursorInside=p.x>=origin.x&&p.y>=origin.y&&p.x<origin.x+client.Width&&p.y<origin.y+client.Height;
            Check();
            return new {focused=GetForegroundWindow()==hwnd,dpi=GetDpiForWindow(hwnd),cursorInside=cursorInside,
                clientWidth=client.Width,clientHeight=client.Height,
                coversDisplay=origin.x<=bounds.left&&origin.y<=bounds.top&&
                    origin.x+client.Width>=bounds.right&&origin.y+client.Height>=bounds.bottom};
        }finally{SetThreadDpiAwarenessContext(dpi);}
    }
    static Input MousePacket(uint flags,int dx=0,int dy=0){
        return new Input {packet=new Union {mouse=new Mouse {flags=flags,x=dx,y=dy}}};
    }
    static Input PhysicalKey(int code,bool up){
        uint scan=MapVirtualKey((uint)code,0);
        if(scan==0)throw new InvalidOperationException("无法映射该按键");
        return new Input{type=1,packet=new Union{keyboard=new Keyboard{
            scan=(ushort)scan,flags=8u|(up?2u:0u)|(code>=37&&code<=40?1u:0u)}}};
    }
    static bool Emit(Input packet){
        return SendInput(1,new Input[]{packet},Marshal.SizeOf(typeof(Input)))==1;
    }
    static void BeginPress(Input down,Input up){
        lock(heldLock){
            RequireForeground();
            if(!Emit(down))throw new InvalidOperationException("Windows 未确认按下操作");
            releases.Add(up);
        }
    }
    // Never gate releases on focus, visibility or the pause event. Only
    // release packets for presses actually accepted by SendInput.
    static bool ReleasePressed(){
        lock(heldLock){
            for(int pass=0;pass<3&&releases.Count>0;pass++){
                for(int i=releases.Count-1;i>=0;i--)if(Emit(releases[i]))releases.RemoveAt(i);
                if(releases.Count>0)Thread.Sleep(8);
            }
            return releases.Count==0;
        }
    }
    public static void EndMotion(){
        ending=true;
        ReleasePressed();
    }
    static void RequireForeground(){
        BeforePhysical(true);
        int actual;
        if(ending||Dialog||GetForegroundWindow()!=hwnd||IsIconic(hwnd)||!IsWindowEnabled(hwnd)||
           !IsWindowVisible(hwnd)||GetWindowThreadProcessId(hwnd,out actual)==0||actual!=owner)
            throw new InvalidOperationException("持续操作目标失焦，已中止");
    }
    static CursorPoint Cursor(){
        CursorPoint p;
        if(!GetCursorPos(out p))throw new InvalidOperationException("无法读取鼠标位置");
        return p;
    }
    static void CheckClient(int x,int y){
        var p=new CursorPoint{x=x,y=y};
        Box area;
        int actual;
        var hit=WindowFromPoint(((long)y<<32)|(uint)x);
        if(GetAncestor(hit,2)!=hwnd||GetWindowThreadProcessId(hit,out actual)==0||
           (actual!=owner&&(hosted==0||actual!=hosted))||!GetClientRect(hwnd,out area)||
           !ScreenToClient(hwnd,ref p)||p.x<0||p.y<0||p.x>=area.right||p.y>=area.bottom)
            throw new InvalidOperationException("鼠标路径离开目标客户区或被遮挡");
    }
    static void VerifyMotionFocus(bool hoverOnly){
        RequireForeground();
        var klass=new StringBuilder(128);
        GetClassName(hwnd,klass,klass.Capacity);
        if(klass.ToString()=="#32770")throw new InvalidOperationException("请勿向对话框发送持续键鼠操作");
        EnsureIdle();
        if(GetAsyncKeyState(5)<0||GetAsyncKeyState(6)<0)
            throw new InvalidOperationException("鼠标正在使用");
        var focused=AutomationElement.FocusedElement;
        if(focused!=null){
            if(focused.Current.IsPassword)throw new InvalidOperationException("检测到密码控件");
            Verify(new Item{node=focused});
            if(!hoverOnly&&focused.Current.ControlType==ControlType.Edit)
                throw new InvalidOperationException("请先离开文本输入框再使用持续操作");
        }
        if(focused==null&&AdminScope)throw new InvalidOperationException("无法核实管理员窗口焦点");
        if(root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.IsPasswordProperty,true))!=null)
            throw new InvalidOperationException("窗口含密码控件，已停止持续操作");
        Check();
        RequireForeground();
    }
    static object Motion(string command){
        if(!(AllowTransfer||AdminScope)||pausedEvent==null||Dialog||ending)
            throw new InvalidOperationException("此窗口未授权持续操作");
        if(!System.Text.RegularExpressions.Regex.IsMatch(command??"",@"\A[0-3],[0-9]{2,4},[0-3](?:,-?[0-9]{1,6}){4}(?:,[0-9]{2}){0,4}\z"))
            throw new InvalidOperationException("持续操作参数无效");
        var a=Array.ConvertAll(command.Split(','),int.Parse);
        int kind=a[0],ms=a[1],button=a[2],x=a[3],y=a[4],ex=a[5],ey=a[6];
        if(ms<40||ms>5000||(kind==0&&(a.Length==7||button!=0||ex!=0||ey!=0))||
           (kind<2&&(x!=0||y!=0))||(kind==2&&button==0)||(kind==3&&button!=0)||
           (kind==1&&(Math.Abs(ex)>1000||Math.Abs(ey)>1000||(ex==0&&ey==0))))
            throw new InvalidOperationException("持续操作超出范围");
        var keys=new List<int>();
        for(int i=7;i<a.Length;i++){
            int code=a[i];
            if(keys.Contains(code)||!(code==16||code==32||(code>=37&&code<=40)||
               (code>=48&&code<=57)||(code>=65&&code<=90)))
                throw new InvalidOperationException("不支持此持续按键");
            keys.Add(code);
        }
        refs.Clear();
        expectedFocus=null;
        VerifyMotionFocus(kind==3&&keys.Count==0&&!AdminScope);
        var dpi=PhysicalPixels();
        var clock=new System.Diagnostics.Stopwatch();
        bool released=false;
        try{
            var bounds=Bounds();
            if(kind>=2){
                CheckClient(x,y);
                CheckClient(ex,ey);
                RequireForeground();
                if(!Emit(AbsoluteMove(x,y)))throw new InvalidOperationException("无法定位鼠标");
                Thread.Sleep(20);
                var p=Cursor();
                if(Math.Abs(p.x-x)>2||Math.Abs(p.y-y)>2)throw new InvalidOperationException("鼠标未到达起点");
            }
            if(kind!=0){
                var p=Cursor();
                CheckClient(p.x,p.y);
            }
            EnsureIdle();
            foreach(int code in keys)if(GetAsyncKeyState(code)<0)throw new InvalidOperationException("目标按键已被占用");
            if(Caption(hwnd)!=title)throw new InvalidOperationException("持续操作期间目标窗口已变化");
            foreach(int code in keys)BeginPress(PhysicalKey(code,false),PhysicalKey(code,true));
            if(button!=0){
                uint flag=button==1?2u:button==2?8u:32u;
                var p=Cursor();
                CheckClient(p.x,p.y);
                BeginPress(MousePacket(flag),MousePacket(flag*2));
            }
            clock.Start();
            int lastX=x,lastY=y;
            while(true){
                RequireForeground();
                var rect=Bounds();
                if(rect.left!=bounds.left||rect.top!=bounds.top||rect.right!=bounds.right||rect.bottom!=bounds.bottom||
                   Caption(hwnd)!=title)throw new InvalidOperationException("持续操作期间目标窗口已变化");
                int elapsed=(int)Math.Min(ms,clock.ElapsedMilliseconds);
                if(kind!=0){
                    var p=Cursor();
                    CheckClient(p.x,p.y);
                    int nx=x+(int)Math.Round((ex-x)*(double)elapsed/ms);
                    int ny=y+(int)Math.Round((ey-y)*(double)elapsed/ms);
                    if(nx!=lastX||ny!=lastY){
                        int dx=nx-lastX,dy=ny-lastY;
                        CheckClient(kind>=2?nx:p.x+dx,kind>=2?ny:p.y+dy);
                        RequireForeground();
                        if(!Emit(kind>=2?AbsoluteMove(nx,ny):MousePacket(1,dx,dy)))
                            throw new InvalidOperationException("Windows 未确认鼠标移动");
                        lastX=nx;lastY=ny;
                    }
                }
                if(elapsed>=ms)break;
                if(pausedEvent.WaitOne(Math.Min(12,ms-elapsed)))throw new InvalidOperationException("用户已接管，持续操作已中止");
            }
        }finally{
            try{released=ReleasePressed();}
            finally{SetThreadDpiAwarenessContext(dpi);}
            if(!released)throw new InvalidOperationException("未能确认释放所有按键或按钮，请立即手动核对");
        }
        RequireForeground();
        return new {dispatched=true,released=true,elapsedMs=clock.ElapsedMilliseconds};
    }
}
