// Only observe activity while the worker is alive. Never store key codes,
// characters or a history of pointer positions. Hooks always pass input on.
public static partial class PiWindow {
    delegate IntPtr InputHook(int code,IntPtr message,IntPtr data);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SetWindowsHookEx(int type,InputHook callback,IntPtr module,uint thread);
    [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook,int code,IntPtr message,IntPtr data);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetMessage(IntPtr buffer,IntPtr window,uint first,uint last);
    static readonly InputHook mouseHook=MouseActivity,keyHook=KeyActivity;
    static readonly System.Diagnostics.Stopwatch activityClock=System.Diagnostics.Stopwatch.StartNew();
    static long mouseUntil,keyUntil;
    static int lastX,lastY;
    static volatile bool monitoring;
    static IntPtr KeyActivity(int code,IntPtr msg,IntPtr data){
        // KBDLLHOOKSTRUCT.flags, LLKHF_INJECTED. Do not read vkCode/scanCode.
        if(code>=0 && (Marshal.ReadInt32(data,8)&0x10)==0)
            Interlocked.Exchange(ref keyUntil,activityClock.ElapsedMilliseconds+1250);
        return CallNextHookEx(IntPtr.Zero,code,msg,data);
    }
    static IntPtr MouseActivity(int code,IntPtr msg,IntPtr data){
        if(code>=0){
            // MSLLHOOKSTRUCT.flags, LLMHF_INJECTED. Track the injected
            // baseline as well, so the next tiny movement is not a jump.
            int x=Marshal.ReadInt32(data),y=Marshal.ReadInt32(data,4);
            bool injected=(Marshal.ReadInt32(data,12)&1)!=0;
            if(injected || msg.ToInt64()!=0x200 || Math.Abs((long)x-lastX)>4 || Math.Abs((long)y-lastY)>4){
                lastX=x;lastY=y;
                if(!injected)Interlocked.Exchange(ref mouseUntil,activityClock.ElapsedMilliseconds+650);
            }
        }
        return CallNextHookEx(IntPtr.Zero,code,msg,data);
    }
    static void MonitorActivity(){
        var started=new ManualResetEventSlim(false);
        var thread=new Thread(delegate(){
            var module=GetModuleHandle(null);
            var buffer=Marshal.AllocHGlobal(64);
            var keyboard=SetWindowsHookEx(13,keyHook,module,0);
            var mouse=SetWindowsHookEx(14,mouseHook,module,0);
            try{
                CursorPoint p;
                if(GetCursorPos(out p)){lastX=p.x;lastY=p.y;}
                monitoring=mouse!=IntPtr.Zero && keyboard!=IntPtr.Zero;
                started.Set();
                // GetMessage delivers low level hooks on this dedicated thread.
                if(monitoring)while(GetMessage(buffer,IntPtr.Zero,0,0)>0){}
            }finally{
                monitoring=false;
                if(mouse!=IntPtr.Zero)UnhookWindowsHookEx(mouse);
                if(keyboard!=IntPtr.Zero)UnhookWindowsHookEx(keyboard);
                Marshal.FreeHGlobal(buffer);
            }
        });
        thread.IsBackground=true;
        thread.Start();
        if(!started.Wait(2000))throw new InvalidOperationException("无法启动用户输入监测");
    }
    static long QuietDelay(){
        if(pausedEvent!=null&&!monitoring)throw new InvalidOperationException("用户输入监测不可用，禁止前台操作");
        return Math.Max(0,Math.Max(Interlocked.Read(ref mouseUntil),Interlocked.Read(ref keyUntil))-activityClock.ElapsedMilliseconds);
    }
    static readonly int[] conflictKeys={1,2,4,5,6,16,17,18,27,91,92};
    public static long IdleDelay(){
        long wait=QuietDelay();
        foreach(int key in conflictKeys)if(GetAsyncKeyState(key)<0)return Math.Max(wait,100);
        return wait;
    }
    // A held CU button would trip GetAsyncKeyState. During a gesture use
    // physical events only, and never gate release packets on this check.
    static void BeforePhysical(bool held=false){
        ReadyForInput();
        if((held?QuietDelay():IdleDelay())>0)throw new InvalidOperationException("用户正在使用键鼠，已让出前台");
    }
    static void BeforeControl(){
        ReadyForInput();
        if(GetForegroundWindow()==hwnd)BeforePhysical();
    }
}
