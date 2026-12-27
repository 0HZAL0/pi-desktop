// Compiled into both the ordinary UIA worker and the optional Windows helper.
public static partial class PiWindow {
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access,bool inherit,int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("advapi32.dll",SetLastError=true)] static extern bool OpenProcessToken(IntPtr process,uint access,out IntPtr token);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token,int type,IntPtr data,int size,out int needed);
    [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr sid);
    [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr sid,uint index);
    [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h,int what,StringBuilder result,int size,out int needed);
    static EventWaitHandle pausedEvent;
    public static void Watch(string name){
        if(String.IsNullOrEmpty(name))return;
        pausedEvent=EventWaitHandle.OpenExisting(name,System.Security.AccessControl.EventWaitHandleRights.Synchronize);
        MonitorActivity();
    }
    static void ReadyForInput(){
        if(pausedEvent!=null && pausedEvent.WaitOne(0))throw new InvalidOperationException("用户已接管，输入已暂停");
        var desktop=OpenInputDesktop(0,false,1);
        if(desktop==IntPtr.Zero)throw new InvalidOperationException("当前不是可操作的用户桌面");
        try{
            int needed;
            var label=new StringBuilder(256);
            if(!GetUserObjectInformation(desktop,2,label,label.Capacity*2,out needed) ||
               !String.Equals(label.ToString(),"Default",StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("安全桌面或其他桌面不可操作");
        }finally{CloseDesktop(desktop);}
    }
    // TokenIntegrityLevel, read with QUERY_LIMITED_INFORMATION and TOKEN_QUERY.
    // Never infer the privilege level from a title, executable name or SendInput.
    public const int TokenAccessDenied=-2;
    public static int Integrity(int pid){
        var process=OpenProcess(0x1000,false,pid);
        IntPtr token=IntPtr.Zero,data=IntPtr.Zero;
        try{
            if(process==IntPtr.Zero)return -1;
            if(!OpenProcessToken(process,8,out token))return Marshal.GetLastWin32Error()==5?TokenAccessDenied:-1;
            int size;
            GetTokenInformation(token,25,IntPtr.Zero,0,out size);
            if(size<1 || size>4096)return -1;
            data=Marshal.AllocHGlobal(size);
            if(!GetTokenInformation(token,25,data,size,out size))return -1;
            var sid=Marshal.ReadIntPtr(data);
            int count=Marshal.ReadByte(GetSidSubAuthorityCount(sid));
            return count==0?-1:Marshal.ReadInt32(GetSidSubAuthority(sid,(uint)(count-1)));
        }finally{
            if(data!=IntPtr.Zero)Marshal.FreeHGlobal(data);
            if(token!=IntPtr.Zero)CloseHandle(token);
            if(process!=IntPtr.Zero)CloseHandle(process);
        }
    }
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h,out long start,out long exit,out long kernel,out long user);
    public static string Birth(int pid){
        var process=OpenProcess(0x1000,false,pid);
        try{
            long start,exit,kernel,user;
            if(process==IntPtr.Zero || !GetProcessTimes(process,out start,out exit,out kernel,out user))
                throw new InvalidOperationException("无法核实应用启动时间");
            return start.ToString();
        }finally{if(process!=IntPtr.Zero)CloseHandle(process);}
    }
    static string Caption(IntPtr h){
        var label=new StringBuilder(4096);
        GetWindowText(h,label,label.Capacity);
        return label.ToString();
    }
    static bool Belongs(IntPtr h,int pid){
        int actual;
        return h!=IntPtr.Zero && GetWindowThreadProcessId(h,out actual)!=0 && actual==pid && IsWindowVisible(h);
    }
    public sealed class Target {
        public string handle,title,parentTitle,birth;
        public int pid,integrity,childIntegrity;
        public bool popup,minimized;
    }
    public static Target Probe(long handle,int pid){
        ReadyForInput();
        var main=new IntPtr(handle);
        if(!Belongs(main,pid))throw new InvalidOperationException("原窗口已关闭或进程已变化");
        var state=new Target{pid=pid,integrity=Integrity(pid),parentTitle=Caption(main),birth=Birth(pid)};
        var active=main;
        for(int depth=0;depth<8;depth++){
            var next=GetWindow(active,6); // GW_ENABLEDPOPUP
            if(next==IntPtr.Zero || next==active)next=GetLastActivePopup(active);
            if(next==active || !Belongs(next,pid) || IsIconic(next))break;
            var parent=GetWindow(next,4);
            if(parent==IntPtr.Zero)break;
            bool owned=false;
            for(int i=0;i<8 && Belongs(parent,pid);i++){
                if(parent==active){owned=true;break;}
                parent=GetWindow(parent,4);
            }
            if(!owned)break;
            var klass=new StringBuilder(100);
            GetClassName(next,klass,klass.Capacity);
            if(IsWindowEnabled(active) && (GetForegroundWindow()!=next || klass.ToString()!="#32770"))break;
            active=next;
        }
        if(!IsWindowEnabled(active))throw new InvalidOperationException("目标被其他进程的对话框阻挡，请手动处理");
        state.popup=main!=active;
        state.handle=active.ToInt64().ToString();
        state.minimized=IsIconic(active);
        state.title=Caption(active);
        return state;
    }
    static bool SensitiveCaption(string caption){
        return System.Text.RegularExpressions.Regex.IsMatch(caption,
            "凭据|身份验证|安全警告|用户帐户控制|用户账户控制|支付|付款|购买|授权登录|确认删除|确认替换|确认另存|credential|security warning|user account control|payment|purchase|authentication|confirm (delete|save as|replace)",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    }
    public static bool Dialog;
    public static bool AdminScope;
    static void CheckPermission(){
        var klass=new StringBuilder(100);
        GetClassName(hwnd,klass,klass.Capacity);
        bool prompt=Dialog || klass.ToString()=="#32770";
        if(SensitiveCaption(title) || ((prompt || AdminScope) &&
            root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.IsPasswordProperty,true))!=null))
            throw new InvalidOperationException("敏感窗口需要用户手动处理，已暂停");
        if(prompt){
            // A confirmation may carry the application's title instead of
            // the name of the destructive action. Inspect local UIA text only.
            var walker=TreeWalker.ControlViewWalker;
            var queue=new Queue<AutomationElement>();
            queue.Enqueue(root);
            for(int i=0;queue.Count>0 && i<80;i++){
                var node=queue.Dequeue();
                if(System.Text.RegularExpressions.Regex.IsMatch(node.Current.Name??"",
                    @"是否.{0,32}(删除|覆盖|替换|丢弃)|确认.{0,16}(付款|购买|下单|删除)|确定要.{0,16}(删除|覆盖)|永久删除|不可撤销|are you sure.{0,50}(delete|discard|replace)|already exists.{0,50}replace|permanently delete|confirm (purchase|payment)",
                    System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                    throw new InvalidOperationException("敏感窗口需要用户手动确认，已暂停");
                for(var child=walker.GetFirstChild(node);child!=null && queue.Count+i<80;child=walker.GetNextSibling(child))
                    queue.Enqueue(child);
            }
        }
        ReadyForInput();
    }
}
